import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { formatDuration } from '../../utils/duration.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'favourites',
  aliases: ['favorites', 'favs', 'fav'],
  category: 'personal',
  description: 'View, add, remove, or play your personal favourite tracks.',
  usage: 'favourites [list|add|remove <pos>|play [pos]]',

  async execute(message, args, context) {
    if (!context.personalRepo) {
      throw new AppError('Personal library is not initialized.', { code: 'DB_UNAVAILABLE' });
    }

    const prefix = context.env?.BOT_PREFIX ?? DEFAULTS.BOT_PREFIX;
    const sub = (args[0] ?? 'list').toLowerCase();

    if (sub === 'list' || sub === 'ls') {
      const rows = context.personalRepo.listFavourites(message.author.id, 25);
      if (rows.length === 0) {
        await context.reply(
          `You have no favourite tracks yet. Click **❤️** on Now Playing or run \`${prefix}fav add\`.`,
        );
        return;
      }

      const lines = rows.slice(0, 15).map(
        (r, idx) =>
          `\`${idx + 1}.\` ${r.uri ? `[${r.title}](${r.uri})` : r.title} (\`${formatDuration(r.duration_ms)}\`)`,
      );
      if (rows.length > 15) {
        lines.push(`*...and ${rows.length - 15} more*`);
      }

      const embed = new EmbedBuilder()
        .setColor(DEFAULTS.EMBED_COLOR)
        .setTitle(`${message.author.username} — Favourites`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: `Use ${prefix}fav play [pos] or ${prefix}fav remove <pos>` });

      await context.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'add') {
      const player = context.audioAdapter?.getPlayer(message.guildId);
      if (!player || !player.current) {
        throw new AppError('Nothing is currently playing to favourite.', {
          code: 'NOTHING_PLAYING',
        });
      }
      const existing = context.personalRepo
        .listFavourites(message.author.id, 50)
        .find((r) => r.track_id === context.personalRepo.constructor.getTrackIdentity(player.current));

      if (existing) {
        await context.reply(`**${player.current.title}** is already in your favourites.`);
        return;
      }
      context.personalRepo.toggleFavourite(message.author.id, player.current);
      await context.reply(`Added **${player.current.title}** to your favourites.`);
      return;
    }

    if (sub === 'remove' || sub === 'rm') {
      const rows = context.personalRepo.listFavourites(message.author.id, 50);
      if (rows.length === 0) {
        throw new AppError('Your favourites list is empty.', { code: 'EMPTY_FAVOURITES' });
      }
      const rawPos = args[1];
      if (!rawPos || !/^\d+$/.test(rawPos)) {
        throw new AppError(`Provide a 1-based position (1–${rows.length}).`, {
          code: 'INVALID_POSITION',
        });
      }
      const pos = Number(rawPos);
      if (pos < 1 || pos > rows.length) {
        throw new AppError(`Position must be between 1 and ${rows.length}.`, {
          code: 'POSITION_OUT_OF_RANGE',
        });
      }
      const target = rows[pos - 1];
      context.personalRepo.removeFavourite(message.author.id, target.track_id);
      await context.reply(`Removed **${target.title}** from your favourites.`);
      return;
    }

    if (sub === 'play') {
      if (!context.playbackService || !context.audioAdapter || !context.playerService) {
        throw new AppError('Audio playback service is not initialized.', {
          code: 'AUDIO_UNAVAILABLE',
        });
      }
      const rows = context.personalRepo.listFavourites(message.author.id, 25);
      if (rows.length === 0) {
        throw new AppError('Your favourites list is empty.', { code: 'EMPTY_FAVOURITES' });
      }

      let targets = rows;
      if (args[1] !== undefined) {
        if (!/^\d+$/.test(args[1])) {
          throw new AppError(`Provide a 1-based position (1–${rows.length}).`, {
            code: 'INVALID_POSITION',
          });
        }
        const pos = Number(args[1]);
        if (pos < 1 || pos > rows.length) {
          throw new AppError(`Position must be between 1 and ${rows.length}.`, {
            code: 'POSITION_OUT_OF_RANGE',
          });
        }
        targets = [rows[pos - 1]];
      }

      context.audioAdapter.requireReadyNode();
      const requester = {
        id: message.author.id,
        tag: message.author.tag,
        username: message.author.username,
      };

      const resolved = [];
      let failed = 0;
      for (const row of targets) {
        const q = row.uri || `${row.title} ${row.author}`;
        try {
          const res = await context.audioAdapter.search({
            query: q,
            source: row.uri ? 'youtube' : row.source_name || 'youtube',
            requester,
          });
          if (res?.tracks?.length > 0 && !res.isError && res.loadType !== 'empty') {
            resolved.push(res.tracks[0]);
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }

      if (resolved.length === 0) {
        throw new AppError('Could not resolve any tracks from your favourites.', {
          code: 'FAVOURITES_UNRESOLVABLE',
        });
      }

      const outcome = await context.playerService.withGuildLock(message.guildId, async () => {
        const player = await context.playerService.ensurePlayerForMember(message);
        return context.playbackService.enqueueTracks(player, resolved);
      });

      const failedNote = failed > 0 ? ` (${failed} unavailable)` : '';
      await context.reply(`Queued **${outcome.addedCount}** favourite track(s)${failedNote}.`);
      return;
    }

    throw new AppError(
      `Unknown subcommand \`${sub}\`. Use \`list\`, \`add\`, \`remove <pos>\`, or \`play [pos]\`.`,
      { code: 'UNKNOWN_SUBCOMMAND' },
    );
  },
};
