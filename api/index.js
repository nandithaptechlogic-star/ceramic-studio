const db = require('../database/db');
const MySQLSessionStore = require('../database/sessionStore');
const { createApp } = require('../server');

const sessionStore = new MySQLSessionStore(db);

module.exports = createApp(db, { sessionStore });
