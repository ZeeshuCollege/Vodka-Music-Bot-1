import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { formatDuration } from '../../utils/duration.js';
import { AppError } from '../../utils/errors.js';

/**
 * Parses tokens with support for quoted multi-word names, e.g.:
 * `,playlist add "Road Trip" Heeriye` -> ['add', 'Road Trip', 'Heeriye']
 * @param {string[]} args
 * @returns {string[]}
 */
export function parseQuotedArgs(args) {
  const joined = args.join(' ').trim();
  if (!joined) return [];

  const tokens = [];
  const regex = /"([^"]+)"|'([^']+)'|(\S+)/g;
  let match;
  while ((match = regex.exec(joined)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

export default {
  name: 'playlist',
  aliases: ['pl'],
  category: 'playlist',
  description: 'Manage and play your saved personal playlists (create, list, view, add, remove, rename, delete, load).',
  usage: 'playlist <create|list|view|add|remove|rename|delete|load> ...',

  async execute(message, args, context) {
    if (!context.playlistService) {
      throw new AppError('Playlist service is not initialized.', { code: 'PLAYLIST_UNAVAILABLE' });
    }

    const prefix = context.env?.BOT_PREFIX ?? DEFAULTS.BOT_PREFIX;
    const tokens = parseQuotedArgs(args);
    const sub = (tokens[0] ?? 'list').toLowerCase();

    if (sub === 'list' || sub === 'ls') {
      const lists = context.playlistService.listPlaylists(message.author.id);
      if (lists.length === 0) {
        await context.reply(
          `You have no saved playlists yet. Create one with \`${prefix}playlist create <name>\`.`,
        );
        return;
      }

      const lines = lists.map(
        (pl, idx) => `**${idx + 1}.** **${pl.name}** — ${pl.track_count} track(s)`,
      );
      const embed = new EmbedBuilder()
        .setColor(DEFAULTS.EMBED_COLOR)
        .setTitle(`${message.author.username} — Playlists`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: `Use ${prefix}playlist view "<name>" or ${prefix}playlist load "<name>"` });

      await context.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'create') {
      const name = tokens.slice(1).join(' ');
      const created = context.playlistService.createPlaylist({
        userId: message.author.id,
        guildId: message.guildId,
        name,
      });
      await context.reply(`Created playlist **${created.name}**.`);
      return;
    }

    if (sub === 'view') {
      const name = tokens.slice(1).join(' ');
      if (!name) {
        throw new AppError(`Usage: \`${prefix}playlist view <name>\`.`, { code: 'MISSING_NAME' });
      }
      const { playlist, tracks } = context.playlistService.viewPlaylist(message.author.id, name);
      if (tracks.length === 0) {
        await context.reply(`Playlist **${playlist.name}** is empty.`);
        return;
      }

      const preview = tracks.slice(0, 15).map(
        (t) =>
          `\`${t.position}.\` ${t.source_uri ? `[${t.title}](${t.source_uri})` : t.title} (\`${formatDuration(t.duration_ms, Boolean(t.is_stream))}\`)`,
      );
      if (tracks.length > 15) {
        preview.push(`*...and ${tracks.length - 15} more track(s)*`);
      }

      const embed = new EmbedBuilder()
        .setColor(DEFAULTS.EMBED_COLOR)
        .setTitle(`Playlist — ${playlist.name}`)
        .setDescription(preview.join('\n'))
        .setFooter({ text: `${tracks.length} track(s)` });

      await context.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'add') {
      const playlistName = tokens[1];
      if (!playlistName) {
        throw new AppError(
          `Usage: \`${prefix}playlist add "<name>" [song or URL]\`.`,
          { code: 'MISSING_NAME' },
        );
      }
      const query = tokens.slice(2).join(' ');
      const { playlist, track, position } = await context.playlistService.addTrack({
        message,
        playlistName,
        query,
      });
      await context.reply(
        `Added **${track.title}** to **${playlist.name}** at position **#${position}**.`,
      );
      return;
    }

    if (sub === 'remove' || sub === 'rm') {
      const playlistName = tokens[1];
      const rawPosition = tokens[2];
      if (!playlistName || !rawPosition) {
        throw new AppError(
          `Usage: \`${prefix}playlist remove "<name>" <position>\`.`,
          { code: 'MISSING_ARGS' },
        );
      }
      const { playlist, removed, position } = context.playlistService.removeTrack({
        userId: message.author.id,
        playlistName,
        rawPosition,
      });
      await context.reply(
        `Removed **${removed.title}** (#${position}) from **${playlist.name}**.`,
      );
      return;
    }

    if (sub === 'rename') {
      const oldName = tokens[1];
      const newName = tokens.slice(2).join(' ');
      if (!oldName || !newName) {
        throw new AppError(
          `Usage: \`${prefix}playlist rename "<old name>" "<new name>"\`.`,
          { code: 'MISSING_ARGS' },
        );
      }
      const updated = context.playlistService.renamePlaylist({
        userId: message.author.id,
        oldName,
        newName,
      });
      await context.reply(`Renamed playlist **${oldName}** to **${updated.name}**.`);
      return;
    }

    if (sub === 'delete' || sub === 'del') {
      const name = tokens.slice(1).join(' ');
      if (!name) {
        throw new AppError(`Usage: \`${prefix}playlist delete <name>\`.`, { code: 'MISSING_NAME' });
      }
      const deleted = context.playlistService.deletePlaylist({
        userId: message.author.id,
        name,
      });
      await context.reply(`Deleted playlist **${deleted.name}**.`);
      return;
    }

    if (sub === 'load' || sub === 'play') {
      const name = tokens.slice(1).join(' ');
      if (!name) {
        throw new AppError(`Usage: \`${prefix}playlist load <name>\`.`, { code: 'MISSING_NAME' });
      }
      const outcome = await context.playlistService.loadPlaylist({ message, name });
      const notes = [];
      if (outcome.failedCount > 0) notes.push(`${outcome.failedCount} could not be resolved`);
      if (outcome.truncatedCount > 0) notes.push(`${outcome.truncatedCount} skipped due to queue limit`);
      const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
      await context.reply(
        `Loaded **${outcome.addedCount}** track(s) from **${outcome.playlist.name}**${suffix}.`,
      );
      return;
    }

    throw new AppError(
      `Unknown subcommand \`${sub}\`. Use: \`create\`, \`list\`, \`view\`, \`add\`, \`remove\`, \`rename\`, \`delete\`, \`load\`.`,
      { code: 'UNKNOWN_SUBCOMMAND' },
    );
  },
};
