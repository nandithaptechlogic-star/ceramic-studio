const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const db = require('../database/db');
const { createApp } = require('../server');

const sessionStore = new MySQLStore(
    {
        createDatabaseTable: true,
        schema: {
            tableName: 'sessions',
            columnNames: {
                session_id: 'session_id',
                expires: 'expires',
                data: 'data'
            }
        }
    },
    db
);

module.exports = createApp(db, { sessionStore });
