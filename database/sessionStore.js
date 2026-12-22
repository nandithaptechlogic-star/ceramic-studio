const session = require('express-session');

/**
 * Lightweight MySQL/MariaDB session store backed by the shared mysql2/promise pool.
 */
class MySQLSessionStore extends session.Store {
    constructor(db) {
        super();
        this.db = db;
        this._tableReady = null;
    }

    async _ensureTable() {
        if (!this._tableReady) {
            this._tableReady = this.db.query(`
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id VARCHAR(128) NOT NULL PRIMARY KEY,
                    expires BIGINT UNSIGNED NOT NULL,
                    data MEDIUMTEXT
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            `);
        }
        return this._tableReady;
    }

    get(sid, callback) {
        this._ensureTable()
            .then(() => this.db.query('SELECT expires, data FROM sessions WHERE session_id = ?', [sid]))
            .then(([rows]) => {
                if (rows.length === 0) return callback(null, null);
                const nowSec = Math.floor(Date.now() / 1000);
                if (Number(rows[0].expires) < nowSec) {
                    return this.destroy(sid, () => callback(null, null));
                }
                return callback(null, JSON.parse(rows[0].data));
            })
            .catch((err) => callback(err));
    }

    set(sid, sess, callback) {
        const maxAgeMs = sess?.cookie?.maxAge || 24 * 60 * 60 * 1000;
        const expires = Math.floor((Date.now() + maxAgeMs) / 1000);
        const data = JSON.stringify(sess);

        this._ensureTable()
            .then(() =>
                this.db.query(
                    `INSERT INTO sessions (session_id, expires, data)
                     VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE expires = VALUES(expires), data = VALUES(data)`,
                    [sid, expires, data]
                )
            )
            .then(() => callback && callback(null))
            .catch((err) => callback && callback(err));
    }

    destroy(sid, callback) {
        this._ensureTable()
            .then(() => this.db.query('DELETE FROM sessions WHERE session_id = ?', [sid]))
            .then(() => callback && callback(null))
            .catch((err) => callback && callback(err));
    }
}

module.exports = MySQLSessionStore;
