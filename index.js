require('dotenv').config();

const { Client, GatewayIntentBits } = require('discord.js');
const Database = require('better-sqlite3');

const db = new Database('times.db');

const tableInfo = db.prepare('PRAGMA table_info(times)').all();
const hasNombre = tableInfo.some(col => col.name === 'nombre');
const hasUserId = tableInfo.some(col => col.name === 'userId');

if (!hasNombre && hasUserId) {
    db.prepare(`
        CREATE TABLE IF NOT EXISTS times_new (
            nombre TEXT PRIMARY KEY,
            startTime INTEGER,
            totalTime INTEGER DEFAULT 0
        )
    `).run();

    db.prepare(`
        INSERT OR IGNORE INTO times_new (nombre, startTime, totalTime)
        SELECT userId, startTime, totalTime FROM times
    `).run();

    db.prepare(`DROP TABLE times`).run();
    db.prepare(`ALTER TABLE times_new RENAME TO times`).run();
}

// Crear tabla
 db.prepare(`
CREATE TABLE IF NOT EXISTS times (
    nombre TEXT PRIMARY KEY,
    startTime INTEGER,
    totalTime INTEGER DEFAULT 0
)
`).run();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

// BOT ONLINE
client.once('ready', () => {
    console.log("\u2705 Bot conectado como " + client.user.tag);
});

// COMANDOS
client.on('messageCreate', (message) => {
    if (message.author.bot) return;

    const args = message.content.split(' ');

    // =========================
    // INICIAR TIME
    // =========================
    if (args[0] === '!time') {
        const nombre = args.slice(1).join(' ');

        if (!nombre) {
            return message.reply('\u26A0\uFE0F Debes escribir un nombre.');
        }

        const user = db.prepare('SELECT * FROM times WHERE nombre = ?').get(nombre);

        if (user && user.startTime) {
            return message.reply('\u26A0\uFE0F ' + nombre + ' ya tiene TIME activo.');
        }

        if (!user) {
            db.prepare('INSERT INTO times (nombre, startTime) VALUES (?, ?)').run(nombre, Date.now());
        } else {
            db.prepare('UPDATE times SET startTime = ? WHERE nombre = ?').run(Date.now(), nombre);
        }

        return message.reply('\uD83D\uDFE2 TIME iniciado para ' + nombre);
    }

    // =========================
    // FINALIZAR TIME
    // =========================
    if (args[0] === '!finalizar') {
        const nombre = args.slice(1).join(' ');

        if (!nombre) {
            return message.reply('\u26A0\uFE0F Debes escribir un nombre.');
        }

        const user = db.prepare('SELECT * FROM times WHERE nombre = ?').get(nombre);

        if (!user || !user.startTime) {
            return message.reply('\u26A0\uFE0F ' + nombre + ' no tiene TIME activo.');
        }

        const worked = Date.now() - user.startTime;
        const total = user.totalTime + worked;

        db.prepare('UPDATE times SET totalTime = ?, startTime = NULL WHERE nombre = ?').run(total, nombre);

        const hours = Math.floor(worked / 1000 / 60 / 60);
        const minutes = Math.floor((worked / 1000 / 60) % 60);

        return message.reply('\uD83D\uDD34 TIME finalizado para ' + nombre + '\n\u23F1\uFE0F Tiempo trabajado: ' + hours + 'h ' + minutes + 'm');
    }

    // =========================
    // VER HORAS
    // =========================
    if (args[0] === '!horas') {
        const nombre = args.slice(1).join(' ');

        if (!nombre) {
            return message.reply('\u26A0\uFE0F Debes escribir un nombre.');
        }

        const user = db.prepare('SELECT * FROM times WHERE nombre = ?').get(nombre);

        if (!user) {
            return message.reply('\uD83D\uDCCA ' + nombre + ' no tiene horas registradas.');
        }

        const totalHours = Math.floor(user.totalTime / 1000 / 60 / 60);
        const totalMinutes = Math.floor((user.totalTime / 1000 / 60) % 60);

        return message.reply('\uD83D\uDCCA ' + nombre + ' tiene ' + totalHours + 'h ' + totalMinutes + 'm acumulados.');
    }

    // =========================
    // TIMES ACTIVOS
    // =========================
    if (message.content === '!times') {
        const activos = db.prepare('SELECT * FROM times WHERE startTime IS NOT NULL').all();

        if (activos.length === 0) {
            return message.reply('📭 No hay TIMES activos.');
        }

        let lista = '🟢 TIMES ACTIVOS:\n\n';

        activos.forEach(user => {
            const worked = Date.now() - user.startTime;
            const hours = Math.floor(worked / 1000 / 60 / 60);
            const minutes = Math.floor((worked / 1000 / 60) % 60);
            lista += '• ' + user.nombre + ' → ' + hours + 'h ' + minutes + 'm\n';
        });

        return message.reply(lista);
    }
});

// LOGIN
client.login(process.env.TOKEN);
