require('dotenv').config();

const { Client, GatewayIntentBits, PermissionsBitField } = require('discord.js');
const Database = require('better-sqlite3');

const db = new Database('times.db');

// Crear o actualizar las tablas necesarias para el sistema de TIMES.
db.prepare(`CREATE TABLE IF NOT EXISTS times (
    nombre TEXT PRIMARY KEY,
    startTime INTEGER,
    totalTime INTEGER DEFAULT 0,
    paused INTEGER DEFAULT 0,
    jd TEXT,
    status TEXT DEFAULT 'inactivo',
    lastUpdate INTEGER
)`).run();

db.prepare(`CREATE TABLE IF NOT EXISTS historial (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT,
    jd TEXT,
    action TEXT,
    startTime INTEGER,
    endTime INTEGER,
    duration INTEGER,
    timestamp INTEGER,
    note TEXT
)`).run();

// Asegura compatibilidad con tablas antiguas de forma no destructiva.
const existingColumns = db.prepare('PRAGMA table_info(times)').all().map(col => col.name);
const columnsToAdd = [
    { name: 'paused', def: 'INTEGER DEFAULT 0' },
    { name: 'jd', def: 'TEXT' },
    { name: 'status', def: "TEXT DEFAULT 'inactivo'" },
    { name: 'lastUpdate', def: 'INTEGER' }
];

for (const column of columnsToAdd) {
    if (!existingColumns.includes(column.name)) {
        db.prepare(`ALTER TABLE times ADD COLUMN ${column.name} ${column.def}`).run();
    }
}

// Normaliza valores nulos en la tabla times.
db.prepare("UPDATE times SET paused = 0 WHERE paused IS NULL").run();
db.prepare("UPDATE times SET status = 'inactivo' WHERE status IS NULL").run();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

// Funciones utilitarias.
const formatDuration = (milliseconds) => {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours}h ${minutes}m ${seconds}s`;
};

const formatTimestamp = (timestamp) => {
    if (!timestamp) return 'N/A';
    return new Date(timestamp).toLocaleString('es-ES');
};

const isAdminOrJD = (member) => {
    if (!member) return false;
    if (member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return true;
    return member.roles.cache.some(role => /jd/i.test(role.name));
};

const getTimeRecord = (nombre) => db.prepare('SELECT * FROM times WHERE nombre = ?').get(nombre);

const createOrUpdateTimeRecord = (nombre, fields) => {
    const setParts = [];
    const values = [];
    for (const key in fields) {
        setParts.push(`${key} = ?`);
        values.push(fields[key]);
    }
    values.push(nombre);
    db.prepare(`UPDATE times SET ${setParts.join(', ')} WHERE nombre = ?`).run(...values);
};

const addHistory = ({ nombre, jd, action, startTime, endTime, duration, note }) => {
    db.prepare(`INSERT INTO historial (nombre, jd, action, startTime, endTime, duration, timestamp, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(nombre, jd, action, startTime, endTime, duration, Date.now(), note || null);
};

client.once('ready', () => {
    console.log('✅ Bot conectado como ' + client.user.tag);
});

client.on('messageCreate', async (message) => {
    if (message.author.bot) return;
    if (!message.content.startsWith('!')) return;

    const [commandRaw, ...args] = message.content.slice(1).trim().split(/\s+/);
    const command = commandRaw.toLowerCase();
    const nombre = args.join(' ').trim();
    const authorTag = `${message.author.username}#${message.author.discriminator}`;

    const requireNombre = () => {
        if (!nombre) {
            message.reply('⚠️ Debes escribir un nombre válido. Ejemplo: `!iniciar Nombre`');
            return false;
        }
        return true;
    };

    const record = nombre ? getTimeRecord(nombre) : null;
    const now = Date.now();

    switch (command) {
        case 'iniciar': {
            if (!requireNombre()) return;
            if (record && record.status === 'activo') {
                return message.reply(`⚠️ ${nombre} ya tiene un TIME activo.`);
            }
            if (record && record.status === 'pausado') {
                return message.reply(`⚠️ ${nombre} está pausado. Usa \`!reanudar ${nombre}\` para continuar.`);
            }

            if (!record) {
                db.prepare(`INSERT INTO times (nombre, startTime, totalTime, paused, jd, status, lastUpdate)
                    VALUES (?, ?, 0, 0, ?, 'activo', ?)
                `).run(nombre, now, authorTag, now);
            } else {
                createOrUpdateTimeRecord(nombre, {
                    startTime: now,
                    paused: 0,
                    status: 'activo',
                    jd: authorTag,
                    lastUpdate: now
                });
            }

            return message.reply(`🟢 TIME iniciado para **${nombre}**\nJD: **${authorTag}**`);
        }

        case 'time': {
            if (!requireNombre()) return;
            if (!record) {
                return message.reply(`⚠️ ${nombre} no tiene un TIME registrado.`);
            }

            const activeElapsed = record.status === 'activo' && record.startTime ? now - record.startTime : 0;
            const totalAccumulated = (record.totalTime || 0) + activeElapsed;
            const estado = record.status === 'activo' ? 'Activo' : record.status === 'pausado' ? 'Pausado' : 'Inactivo';

            return message.reply(`📌 **TIME de ${nombre}**\n` +
                `• Estado: **${estado}**\n` +
                `• JD encargado: **${record.jd || 'N/A'}**\n` +
                `• Tiempo acumulado actual: **${formatDuration(totalAccumulated)}**${record.status === 'activo' ? `\n• Iniciado: **${formatTimestamp(record.startTime)}**` : ''}`
            );
        }

        case 'finalizar': {
            if (!requireNombre()) return;
            if (!record || (record.status !== 'activo' && record.status !== 'pausado')) {
                return message.reply(`⚠️ ${nombre} no tiene un TIME activo ni pausado.`);
            }

            const wasActive = record.status === 'activo';
            const elapsed = wasActive && record.startTime ? now - record.startTime : 0;
            const total = (record.totalTime || 0) + elapsed;

            createOrUpdateTimeRecord(nombre, {
                startTime: null,
                totalTime: total,
                paused: 0,
                status: 'inactivo',
                lastUpdate: now
            });

            if (wasActive) {
                addHistory({
                    nombre,
                    jd: record.jd || authorTag,
                    action: 'finalizado',
                    startTime: record.startTime,
                    endTime: now,
                    duration: elapsed,
                    note: `Finalizado por ${authorTag}`
                });
            } else {
                addHistory({
                    nombre,
                    jd: record.jd || authorTag,
                    action: 'finalizado',
                    startTime: null,
                    endTime: now,
                    duration: 0,
                    note: `Finalizado desde pausa por ${authorTag}`
                });
            }

            return message.reply(`🔴 TIME finalizado para **${nombre}**\n• Tiempo total acumulado: **${formatDuration(total)}**`);
        }

        case 'pausar': {
            if (!requireNombre()) return;
            if (!record || record.status !== 'activo') {
                return message.reply(`⚠️ ${nombre} no tiene un TIME activo para pausar.`);
            }

            const elapsed = now - record.startTime;
            const total = (record.totalTime || 0) + elapsed;

            createOrUpdateTimeRecord(nombre, {
                startTime: null,
                totalTime: total,
                paused: 1,
                status: 'pausado',
                lastUpdate: now
            });

            addHistory({
                nombre,
                jd: record.jd || authorTag,
                action: 'pausado',
                startTime: record.startTime,
                endTime: now,
                duration: elapsed,
                note: `Pausado por ${authorTag}`
            });

            return message.reply(`⏸️ TIME pausado para **${nombre}**\n• Tiempo acumulado: **${formatDuration(total)}**`);
        }

        case 'reanudar': {
            if (!requireNombre()) return;
            if (!record || record.status !== 'pausado') {
                return message.reply(`⚠️ ${nombre} no tiene un TIME pausado para reanudar.`);
            }

            createOrUpdateTimeRecord(nombre, {
                startTime: now,
                paused: 0,
                status: 'activo',
                lastUpdate: now
            });

            return message.reply(`▶️ TIME reanudado para **${nombre}**\n• Tiempo acumulado hasta ahora: **${formatDuration(record.totalTime || 0)}**`);
        }

        case 'times': {
            const activos = db.prepare(`SELECT * FROM times WHERE status = 'activo' ORDER BY jd, nombre`).all();
            if (activos.length === 0) {
                return message.reply('📭 No hay TIMES activos en este momento.');
            }

            const lines = activos.map(user => {
                const elapsed = user.startTime ? now - user.startTime : 0;
                return `• **${user.nombre}** → ${formatDuration(elapsed)} | JD: **${user.jd || 'N/A'}**`;
            });

            return message.reply('🟢 **TIMES ACTIVOS:**\n' + lines.join('\n'));
        }

        case 'horas': {
            if (!requireNombre()) return;
            if (!record) {
                return message.reply(`⚠️ ${nombre} no tiene horas registradas.`);
            }

            const activeElapsed = record.status === 'activo' && record.startTime ? now - record.startTime : 0;
            const total = (record.totalTime || 0) + activeElapsed;

            return message.reply(`📊 **Horas acumuladas de ${nombre}:**\n• Total: **${formatDuration(total)}**\n• Estado actual: **${record.status || 'inactivo'}**`);
        }

        case 'timesacumulados': {
            const allTimes = db.prepare('SELECT nombre, totalTime FROM times ORDER BY totalTime DESC').all();
            if (allTimes.length === 0) {
                return message.reply('📭 No hay registros de horas acumuladas aún.');
            }

            const lines = allTimes.map((user, index) => `**${index + 1}.** ${user.nombre} — **${formatDuration(user.totalTime || 0)}**`);
            return message.reply('📈 **Ranking de horas acumuladas:**\n' + lines.join('\n'));
        }

        case 'resetear': {
            if (!requireNombre()) return;
            if (!isAdminOrJD(message.member)) {
                return message.reply('⛔ No tienes permisos para usar este comando.');
            }
            if (!record) {
                return message.reply(`⚠️ ${nombre} no tiene registro para resetear.`);
            }

            createOrUpdateTimeRecord(nombre, {
                totalTime: 0,
                startTime: null,
                paused: 0,
                status: 'inactivo',
                jd: null,
                lastUpdate: now
            });

            return message.reply(`♻️ Horas resetadas para **${nombre}**.`);
        }

        case 'resetear_todos': {
            if (!isAdminOrJD(message.member)) {
                return message.reply('⛔ No tienes permisos para usar este comando.');
            }

            db.prepare(`UPDATE times SET totalTime = 0, startTime = NULL, paused = 0, status = 'inactivo', jd = NULL, lastUpdate = ?`).run(now);
            return message.reply('♻️ Se han resetado las horas de todos los miembros.');
        }

        case 'historial': {
            if (!requireNombre()) return;
            const historyRows = db.prepare('SELECT * FROM historial WHERE nombre = ? ORDER BY timestamp DESC LIMIT 20').all(nombre);
            if (!historyRows.length) {
                return message.reply(`📁 No hay historial para ${nombre}.`);
            }

            const lines = historyRows.map(row => {
                const actionLabel = row.action.charAt(0).toUpperCase() + row.action.slice(1);
                return `• **${actionLabel}** | JD: **${row.jd || 'N/A'}** | Inicio: ${formatTimestamp(row.startTime)} | Fin: ${formatTimestamp(row.endTime)} | Duración: ${formatDuration(row.duration || 0)}`;
            });

            return message.reply(`📁 **Historial de ${nombre}:**\n` + lines.join('\n'));
        }

        default:
            return;
    }
});

if (!process.env.TOKEN) {
    console.error('❌ TOKEN no definido. Define process.env.TOKEN antes de iniciar el bot.');
    process.exit(1);
}

client.login(process.env.TOKEN);
