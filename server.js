const express = require("express");
const crypto = require("crypto");
const TelegramBot = require("node-telegram-bot-api");

const PORT = process.env.PORT || 3000;
const SHARED_SECRET = process.env.SHARED_SECRET || "CHANGE-ME";
const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TARGET_URL =
  process.env.TARGET_URL || "https://example.com/gdz-9-klass-matematika";
const ONLINE_WINDOW_MS = 2 * 60 * 1000; // браузер считается "на связи", если опрашивал сервер за последние 2 минуты

// Храним в памяти (для учебного/личного проекта этого достаточно;
// для продакшена замените на базу данных).
const clients = {}; // clientId -> { name, lastSeen }
const pending = {}; // clientId -> { url, id }

const app = express();
app.use(express.json());

function checkSecret(req, res, next) {
  const secret = req.query.secret || req.body?.secret;
  if (secret !== SHARED_SECRET) {
    return res.status(403).json({ error: "forbidden" });
  }
  next();
}

app.post("/register", checkSecret, (req, res) => {
  const { client_id, name } = req.body;
  if (!client_id) return res.status(400).json({ error: "client_id required" });
  clients[client_id] = { name: name || "Без имени", lastSeen: Date.now() };
  res.json({ ok: true });
});

app.get("/poll", checkSecret, (req, res) => {
  const clientId = req.query.client_id;
  if (!clientId) return res.status(400).json({ error: "client_id required" });

  if (clients[clientId]) {
    clients[clientId].lastSeen = Date.now();
  } else {
    clients[clientId] = { name: "Без имени", lastSeen: Date.now() };
  }

  const cmd = pending[clientId];
  if (cmd) {
    delete pending[clientId];
    return res.json({ command: cmd });
  }
  res.json({ command: null });
});

app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));

// ===================== Telegram-бот =====================
if (!TELEGRAM_TOKEN) {
  console.warn(
    "TELEGRAM_BOT_TOKEN не задан — бот не запущен, работает только HTTP API."
  );
} else {
  const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

  bot.onText(/\/start/, (msg) => {
    bot.sendMessage(
      msg.chat.id,
      "Команды:\n/clients — список подключённых браузеров\nПосле /clients нажмите на кнопку, чтобы открыть страницу у выбранного браузера."
    );
  });

  bot.onText(/\/clients/, (msg) => {
    const now = Date.now();
    const online = Object.entries(clients).filter(
      ([, c]) => now - c.lastSeen < ONLINE_WINDOW_MS
    );

    if (online.length === 0) {
      return bot.sendMessage(msg.chat.id, "Сейчас нет браузеров на связи.");
    }

    const keyboard = online.map(([id, c]) => [
      { text: `Открыть у: ${c.name}`, callback_data: `open:${id}` },
    ]);

    bot.sendMessage(msg.chat.id, "Выберите браузер:", {
      reply_markup: { inline_keyboard: keyboard },
    });
  });

  bot.on("callback_query", (query) => {
    const [action, clientId] = query.data.split(":");
    if (action === "open") {
      pending[clientId] = { url: TARGET_URL, id: crypto.randomUUID() };
      bot.answerCallbackQuery(query.id, { text: "Команда отправлена" });
      bot.sendMessage(
        query.message.chat.id,
        `Команда на открытие страницы отправлена: ${
          clients[clientId]?.name || clientId
        }.\nОна выполнится при следующем опросе сервера этим браузером (обычно в течение минуты) и только если там включено удалённое открытие.`
      );
    }
  });

  console.log("Telegram bot started");
}
