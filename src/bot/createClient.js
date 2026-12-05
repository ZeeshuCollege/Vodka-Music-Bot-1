import { Client, Collection, GatewayIntentBits } from 'discord.js';

/**
 * Creates the configured discord.js Client for Vodka Music 1.
 * Includes GuildMessages and MessageContent because prefix commands are enabled.
 * @returns {import('discord.js').Client}
 */
export function createClient() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  client.commands = new Collection();
  client.aliases = new Collection();

  return client;
}
