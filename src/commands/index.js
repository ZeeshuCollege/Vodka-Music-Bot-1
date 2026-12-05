import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Loads all prefix command modules under src/commands/<category>/<file>.js
 * and registers them onto client.commands and client.aliases.
 * @param {import('discord.js').Client} client
 * @param {string} [commandsRoot]
 */
export async function loadCommands(
  client,
  commandsRoot = path.resolve(process.cwd(), 'src', 'commands'),
) {
  client.commands.clear();
  client.aliases.clear();

  const entries = await fs.readdir(commandsRoot, { withFileTypes: true });
  const loaded = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const categoryDir = path.join(commandsRoot, entry.name);
    const files = await fs.readdir(categoryDir, { withFileTypes: true });

    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith('.js')) continue;

      const fullPath = path.join(categoryDir, file.name);
      const mod = await import(pathToFileURL(fullPath).href);
      const command = mod.default ?? mod;

      if (!command?.name || typeof command.execute !== 'function') {
        throw new Error(`Invalid command module at ${fullPath}: missing name or execute()`);
      }

      const name = command.name.toLowerCase();
      if (client.commands.has(name)) {
        throw new Error(`Duplicate command name detected: "${name}"`);
      }

      client.commands.set(name, command);
      loaded.push(name);

      for (const alias of command.aliases ?? []) {
        const normalizedAlias = alias.toLowerCase();
        if (client.commands.has(normalizedAlias) || client.aliases.has(normalizedAlias)) {
          throw new Error(`Duplicate command alias detected: "${normalizedAlias}"`);
        }
        client.aliases.set(normalizedAlias, name);
      }
    }
  }

  return loaded;
}
