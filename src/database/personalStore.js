import { SqliteConnection } from './connection.js';
import { runMigrations } from './migrate.js';
import { PersonalRepository } from './repositories/personalRepository.js';

/**
 * Backwards-compatible wrapper around SqliteConnection + migrations + PersonalRepository
 * used by existing tests or standalone callers.
 */
export class PersonalStore extends PersonalRepository {
  /**
   * @param {string} dbPath
   */
  constructor(dbPath = './data/vodka-music.sqlite') {
    const conn = new SqliteConnection(dbPath);
    runMigrations(conn);
    super(conn);
    this.connection = conn;
  }

  close() {
    this.connection.close();
  }
}
