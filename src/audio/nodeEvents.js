/**
 * Computes bounded exponential backoff with up to 20% jitter.
 * @param {number} attempt 1-based attempt number
 * @param {number} [baseMs]
 * @param {number} [maxMs]
 * @param {() => number} [randomFn]
 * @returns {number}
 */
export function calculateBackoffWithJitter(
  attempt,
  baseMs = 5000,
  maxMs = 300000,
  randomFn = Math.random,
) {
  const safeAttempt = Math.max(1, attempt);
  const exp = Math.min(baseMs * Math.pow(2, safeAttempt - 1), maxMs);
  const jitter = Math.floor(exp * 0.2 * randomFn());
  return Math.min(exp + jitter, maxMs);
}

/**
 * Registers Moonlink node lifecycle listeners once and manages bounded fallback recovery
 * if a node exhausts its built-in retries while the bot is still running.
 * @param {import('moonlink.js').Manager} manager
 * @param {{
 *   logger: import('pino').Logger,
 *   nodeConfig: Record<string, unknown>,
 *   isShuttingDown: () => boolean,
 *   onNodeReady?: (node: import('moonlink.js').Node) => void,
 *   baseRecoveryMs?: number,
 *   maxRecoveryMs?: number
 * }} deps
 */
export function registerNodeEvents(
  manager,
  {
    logger,
    nodeConfig,
    isShuttingDown,
    onNodeReady,
    baseRecoveryMs = 15000,
    maxRecoveryMs = 300000,
  },
) {
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const recoveryTimers = new Map();
  /** @type {Map<string, number>} */
  const recoveryAttempts = new Map();

  function clearRecoveryTimer(identifier) {
    const timer = recoveryTimers.get(identifier);
    if (timer) {
      clearTimeout(timer);
      recoveryTimers.delete(identifier);
    }
  }

  function scheduleRecovery(identifier) {
    if (isShuttingDown() || recoveryTimers.has(identifier)) {
      return;
    }

    const attempt = (recoveryAttempts.get(identifier) ?? 0) + 1;
    recoveryAttempts.set(identifier, attempt);
    const delayMs = calculateBackoffWithJitter(attempt, baseRecoveryMs, maxRecoveryMs);

    logger.warn(
      { identifier, attempt, delayMs },
      'Audio node destroyed; scheduling bounded recovery attempt',
    );

    const timer = setTimeout(() => {
      recoveryTimers.delete(identifier);
      if (isShuttingDown()) return;

      try {
        const existing = manager.nodes.nodes.get(identifier);
        if (existing && !existing.destroyed) {
          return;
        }
        if (existing && existing.destroyed) {
          manager.nodes.nodes.delete(identifier);
        }

        manager.nodes.add(nodeConfig);
        const added = manager.nodes.nodes.get(identifier);
        added?.connect();
      } catch (error) {
        logger.error({ err: error, identifier }, 'Failed to re-add audio node during recovery');
        scheduleRecovery(identifier);
      }
    }, delayMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    recoveryTimers.set(identifier, timer);
  }

  manager.on('nodeCreate', (node) => {
    logger.info(
      {
        identifier: node.identifier,
        host: node.host,
        port: node.port,
        secure: node.secure,
      },
      'Audio node created',
    );
  });

  manager.on('nodeConnected', (node) => {
    logger.info({ identifier: node.identifier }, 'Audio node socket connected');
  });

  manager.on('nodeReady', (node, payload) => {
    clearRecoveryTimer(node.identifier);
    recoveryAttempts.delete(node.identifier);
    logger.info(
      {
        identifier: node.identifier,
        sessionId: node.sessionId,
        resumed: Boolean(payload?.resumed ?? node.resumed),
        isNodeLink: Boolean(node.isNodeLink),
      },
      'Audio node ready',
    );
    onNodeReady?.(node);
  });

  manager.on('nodeReconnecting', (node, attempt) => {
    logger.warn({ identifier: node.identifier, attempt }, 'Audio node reconnecting');
  });

  manager.on('nodeReconnect', (node) => {
    clearRecoveryTimer(node.identifier);
    recoveryAttempts.delete(node.identifier);
    logger.info({ identifier: node.identifier }, 'Audio node reconnected');
  });

  manager.on('nodeResume', (node) => {
    clearRecoveryTimer(node.identifier);
    recoveryAttempts.delete(node.identifier);
    logger.info({ identifier: node.identifier, sessionId: node.sessionId }, 'Audio node session resumed');
  });

  manager.on('nodeDisconnect', (node, code, reason) => {
    logger.warn(
      { identifier: node.identifier, code, reason: reason || 'No reason provided' },
      'Audio node disconnected',
    );
  });

  manager.on('nodeError', (node, error) => {
    logger.error(
      { identifier: node.identifier, err: error },
      'Audio node error',
    );
  });

  manager.on('nodeStateChange', (node, oldState, newState) => {
    logger.debug(
      { identifier: node.identifier, oldState, newState },
      'Audio node state changed',
    );
  });

  manager.on('nodeDestroy', (identifier) => {
    logger.warn({ identifier }, 'Audio node destroyed');
    if (!isShuttingDown() && identifier === nodeConfig.identifier) {
      scheduleRecovery(identifier);
    }
  });

  return {
    clearAllRecoveryTimers() {
      for (const timer of recoveryTimers.values()) {
        clearTimeout(timer);
      }
      recoveryTimers.clear();
    },
  };
}
