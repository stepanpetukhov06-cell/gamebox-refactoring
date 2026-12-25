const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDatabase, hashPassword, verifyPassword, withTransaction } = require('./database');

const db = openDatabase();
const PUBLIC = path.resolve(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_CART_QUANTITY_PER_PRODUCT = 99;
const RUBLES_PER_BONUS_POINT = 20;

class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const cookieValue = (req) => (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('gamebox_session='))?.slice(16);
function session(req) {
    const token = cookieValue(req);
    return token && /^[a-f0-9]{64}$/.test(token)
        ? db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hash(token), Date.now())
        : null;
}
function newSession(req, res, userId = null) {
    const old = session(req);
    const token = crypto.randomBytes(32).toString('hex');
    const key = hash(token);
    const expires = Date.now() + SESSION_TTL;
    db.exec('BEGIN IMMEDIATE');
    try {
        if (userId && old && !old.user_id) {
            db.prepare(`INSERT INTO cart_items (user_id, product_id, quantity)
                SELECT ?, product_id, quantity FROM guest_cart_items WHERE session_key = ?
                ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = MIN(${MAX_CART_QUANTITY_PER_PRODUCT}, quantity + excluded.quantity)`).run(userId, old.token_hash);
        }
        if (old) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(old.token_hash);
        db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
        db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(key, userId, expires);
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
    const secure = process.env.SECURE_COOKIES === '1' ? '; Secure' : '';
    res.setHeader('Set-Cookie', 'gamebox_session=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + Math.floor(SESSION_TTL / 1000) + secure);
    return db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(key);
}
function getUser(req) {
    const s = session(req);
    return s?.user_id ? db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(s.user_id) || null : null;
}
function requireUser(req, admin = false) {
    const user = getUser(req);
    if (!user) fail(401, 'Войдите в аккаунт, чтобы продолжить.');
    if (admin && user.role !== 'admin') fail(403, 'Доступ разрешён только администратору.');
    return user;
}
function send(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
}
async function body(req) {
    if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) fail(415, 'Ожидается формат JSON.');
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536) fail(413, 'Слишком большой запрос.');
        chunks.push(chunk);
    }
    try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
        return value;
    } catch { fail(400, 'Некорректный запрос.'); }
}
function string(value, label, min, max) {
    if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) fail(400, 'Поле «' + label + '» должно содержать от ' + min + ' до ' + max + ' символов.');
    return value.trim();
}
function integer(value, label, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) fail(400, 'Поле «' + label + '» должно быть целым числом от ' + min + ' до ' + max + '.');
    return value;
}
function productData(data) {
    const image = string(data.image ?? '', 'Фото', 0, 1000);
    if (image && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(image) && !/^https?:\/\/[^\s]+$/i.test(image)) fail(400, 'Укажите URL фото или локальный путь /assets/имя-файла.');
    return {
        name: string(data.name, 'Название', 2, 100),
        category: string(data.category, 'Категория', 2, 60),
        short_description: string(data.short_description, 'Краткое описание', 5, 250),
        description: string(data.description, 'Описание', 10, 3000),
        price: integer(data.price, 'Цена', 1, 1000000),
        players: string(data.players, 'Игроки', 1, 30),
        duration: string(data.duration, 'Время игры', 1, 40),
        age: string(data.age, 'Возраст', 1, 15),
        image
    };
}
const productSelect = 'SELECT p.*, COALESCE(ROUND(AVG(r.rating), 1), 0) AS rating, COUNT(r.id) AS review_count FROM products p LEFT JOIN reviews r ON r.product_id=p.id';
function getProduct(id) {
    const item = db.prepare(productSelect + ' WHERE p.id=? GROUP BY p.id').get(id);
    if (!item) fail(404, 'Игра не найдена.');
    return item;
}
const accountCart = { table: 'cart_items', key: 'user_id' };
const guestCart = { table: 'guest_cart_items', key: 'session_key' };
function getCart(owner, { table, key }) {
    const items = owner == null ? [] : db.prepare(`SELECT p.*, c.quantity, p.price * c.quantity AS subtotal FROM ${table} c JOIN products p ON p.id=c.product_id WHERE c.${key}=? ORDER BY p.id`).all(owner);
    return { items, total: items.reduce((sum, item) => sum + item.subtotal, 0), count: items.reduce((sum, item) => sum + item.quantity, 0) };
}
const orderTransitions = {
    new: ['processing', 'cancelled'],
    processing: ['completed', 'cancelled'],
    completed: [],
    cancelled: []
};
function canReview(userId, productId) {
    return Boolean(userId && db.prepare(`SELECT 1 FROM orders o
        JOIN order_items i ON i.order_id = o.id
        WHERE o.user_id = ? AND i.product_id = ? AND o.status = 'completed' LIMIT 1`).get(userId, productId));
}

function readOrders({ contacts = '', accounts = '', where = '', parameters = [] }) {
    const rows = db.prepare(`SELECT o.id, o.created_at, o.total, o.status ${contacts},
        i.name AS item_name, i.quantity, i.price
        FROM orders o ${accounts} LEFT JOIN order_items i ON i.order_id = o.id
        ${where} ORDER BY o.id DESC, i.rowid`).all(...parameters);
    const orders = new Map();
    for (const { item_name, quantity, price, ...details } of rows) {
        if (!orders.has(details.id)) orders.set(details.id, { ...details, items: [] });
        if (item_name !== null) orders.get(details.id).items.push({ name: item_name, quantity, price });
    }
    return [...orders.values()].map(order => ({
        ...order,
        bonus_points: order.user_id === null || order.status !== 'completed' ? 0 : Math.floor(order.total / RUBLES_PER_BONUS_POINT)
    }));
}

function listCustomerOrders(userId) {
    return readOrders({ where: 'WHERE o.user_id = ?', parameters: [userId] });
}

function listAdminOrders() {
    const orders = readOrders({
        contacts: ', o.user_id, o.customer_name, o.customer_email, u.email AS account_email',
        accounts: 'LEFT JOIN users u ON u.id = o.user_id'
    });
    return orders.map(order => ({ ...order, allowed_statuses: orderTransitions[order.status] }));
}

async function checkoutOrder(req, res) {
    const data = await body(req);
    const name = string(data.name, 'Имя', 2, 50);
    const email = string(data.email, 'Электронная почта', 5, 100).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Укажите корректный адрес почты.');
    const s = session(req);
    const userId = s?.user_id ?? null;
    const target = userId ? accountCart : guestCart;
    const owner = userId ?? s?.token_hash;
    const order = withTransaction(db, 'BEGIN IMMEDIATE', () => {
        const { items, total } = getCart(owner, target);
        if (!items.length) fail(409, 'Добавьте игры в корзину.');
        if (data.total !== total) fail(409, 'Сумма изменилась. Проверьте корзину перед оформлением.');
        const reserve = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
        for (const item of items) {
            if (!reserve.run(item.quantity, item.id, item.quantity).changes) {
                fail(409, 'Недостаточно экземпляров игры «' + item.name + '». Проверьте корзину.');
            }
        }
        const result = db.prepare('INSERT INTO orders (user_id, customer_name, customer_email, total, stock_reserved) VALUES (?, ?, ?, ?, 1)').run(userId, name, email, total);
        const id = Number(result.lastInsertRowid);
        const addItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, quantity, price) VALUES (?, ?, ?, ?, ?)');
        for (const item of items) addItem.run(id, item.id, item.name, item.quantity, item.price);
        db.prepare(`DELETE FROM ${target.table} WHERE ${target.key}=?`).run(owner);
        return { id, total };
    });
    return send(res, 201, { order });
}

async function handleCartRequest(req, res, method, match) {
    const data = method === 'POST' || method === 'PUT' ? await body(req) : null;
    const isGuest = match[1] === 'guest-cart';
    const target = isGuest ? guestCart : accountCart;
    const { table, key } = target;
    const existingSession = isGuest ? session(req) : null;
    if (existingSession?.user_id) fail(409, 'Обновите страницу для работы с корзиной аккаунта.');
    let owner = isGuest ? existingSession?.token_hash : requireUser(req).id;
    if (method === 'POST') {
        const id = integer(data.product_id, 'Товар', 1, Number.MAX_SAFE_INTEGER);
        const quantity = integer(data.quantity ?? 1, 'Количество', 1, MAX_CART_QUANTITY_PER_PRODUCT);
        const product = getProduct(id);
        const existing = owner == null ? 0 : db.prepare(`SELECT quantity FROM ${table} WHERE ${key} = ? AND product_id = ?`).get(owner, id)?.quantity ?? 0;
        if (existing + quantity > product.stock) fail(409, 'Доступно экземпляров: ' + product.stock + '.');
        owner ??= newSession(req, res).token_hash;
        const result = db.prepare(`INSERT INTO ${table} (${key}, product_id, quantity) VALUES (?, ?, ?)
            ON CONFLICT(${key}, product_id) DO UPDATE SET quantity = quantity + excluded.quantity
            WHERE quantity + excluded.quantity <= ${MAX_CART_QUANTITY_PER_PRODUCT}`).run(owner, id, quantity);
        if (!result.changes) fail(400, 'В корзине не может быть больше ' + MAX_CART_QUANTITY_PER_PRODUCT + ' экземпляров одной игры.');
    } else if (method === 'PUT') {
        const quantity = integer(data.quantity, 'Количество', 1, MAX_CART_QUANTITY_PER_PRODUCT);
        const id = Number(match[2]);
        const item = owner == null ? null : db.prepare(`SELECT c.quantity, p.stock FROM ${table} c JOIN products p ON p.id = c.product_id WHERE c.${key} = ? AND c.product_id = ?`).get(owner, id);
        if (!item) fail(404, 'Игра отсутствует в корзине.');
        if (quantity > item.stock && quantity > item.quantity) fail(409, 'Доступно экземпляров: ' + item.stock + '.');
        db.prepare(`UPDATE ${table} SET quantity=? WHERE ${key}=? AND product_id=?`).run(quantity, owner, id);
    } else if (method === 'DELETE' && owner != null) {
        db.prepare(`DELETE FROM ${table} WHERE ${key}=? AND product_id=?`).run(owner, Number(match[2]));
    }
    return send(res, 200, getCart(owner, target));
}

async function handleAdminRequest(req, res, method, route) {
    requireUser(req, true);
    if (method === 'GET' && route === '/api/admin/orders') {
        return send(res, 200, { orders: listAdminOrders() });
    }
    let match = route.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
    if (method === 'PATCH' && match) {
        const id = integer(Number(match[1]), 'Номер заказа', 1, Number.MAX_SAFE_INTEGER);
        const { status, previousStatus } = await body(req);
        if (typeof status !== 'string' || !Object.hasOwn(orderTransitions, status)) fail(400, 'Неизвестный статус заказа.');
        const order = db.prepare('SELECT status, stock_reserved FROM orders WHERE id = ?').get(id);
        if (!order) fail(404, 'Заказ не найден.');
        if (order.status === status) return send(res, 200, { id, status });
        if (order.status !== previousStatus || !orderTransitions[order.status].includes(status)) {
            fail(409, 'Статус изменился или переход недоступен. Обновите список заказов.');
        }
        withTransaction(db, 'BEGIN IMMEDIATE', () => {
            const update = db.prepare('UPDATE orders SET status = ? WHERE id = ? AND status = ?').run(status, id, order.status);
            if (!update.changes) fail(409, 'Статус изменился. Обновите список заказов.');
            if (status === 'cancelled' && order.stock_reserved) {
                db.prepare(`UPDATE products SET stock = stock + (
                    SELECT SUM(quantity) FROM order_items WHERE order_id = ? AND product_id = products.id
                ) WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ?)`).run(id, id);
            }
        });
        return send(res, 200, { id, status });
    }
    if (route === '/api/admin/products' && method === 'POST') {
        const data = await body(req);
        const product = productData(data);
        const stock = integer(data.stock ?? 0, 'Остаток', 0, 1000000);
        const result = db.prepare(`INSERT INTO products (name, category, short_description, description, price, players, duration, age, image, stock)
            VALUES ($name, $category, $short_description, $description, $price, $players, $duration, $age, $image, $stock)`).run({ ...product, stock });
        return send(res, 201, { product: getProduct(Number(result.lastInsertRowid)) });
    }
    match = route.match(/^\/api\/admin\/products\/(\d+)$/);
    if (match) {
        const id = Number(match[1]);
        getProduct(id);
        if (method === 'PUT') {
            const data = await body(req);
            const product = productData(data);
            const stock = data.stock === undefined ? null : integer(data.stock, 'Остаток', 0, 1000000);
            const expected = stock === null ? null : integer(data.previous_stock, 'Исходный остаток', 0, Number.MAX_SAFE_INTEGER);
            const updated = db.prepare(`UPDATE products SET name=$name,category=$category,short_description=$short_description,description=$description,price=$price,
                players=$players,duration=$duration,age=$age,image=$image,stock=COALESCE($stock,stock)
                WHERE id=$id AND ($expected IS NULL OR stock=$expected)`).run({ ...product, stock, id, expected });
            if (!updated.changes) fail(409, 'Остаток изменился. Обновите каталог и повторите редактирование.');
            return send(res, 200, { product: getProduct(id) });
        }
        if (method === 'DELETE') {
            db.prepare('DELETE FROM products WHERE id=?').run(id);
            return send(res, 200, { ok: true });
        }
    }
    fail(404, 'Маршрут не найден.');
}

async function api(req, res, url) {
    const method = req.method;
    const route = url.pathname;
    if (!['GET', 'HEAD'].includes(method) && req.headers.origin) {
        if (req.headers.origin !== 'http://' + req.headers.host && req.headers.origin !== 'https://' + req.headers.host) fail(403, 'Запрос с другого сайта запрещён.');
    }
    if (method === 'GET' && route === '/api/me') {
        return send(res, 200, { user: getUser(req) });
    }
    if (method === 'GET' && route === '/api/captcha') {
        const s = session(req) || newSession(req, res);
        const a = crypto.randomInt(2, 10), b = crypto.randomInt(1, 10);
        db.prepare('UPDATE sessions SET captcha_answer=?, captcha_expires=? WHERE token_hash=?').run(a + b, Date.now() + 5 * 60 * 1000, s.token_hash);
        return send(res, 200, { question: a + ' + ' + b + ' = ?' });
    }
    if (method === 'POST' && route === '/api/register') {
        const data = await body(req);
        const s = session(req);
        if (!s || s.captcha_answer === null || s.captcha_expires < Date.now()) fail(400, 'Обновите капчу и попробуйте снова.');
        db.prepare('UPDATE sessions SET captcha_answer=NULL, captcha_expires=NULL WHERE token_hash=?').run(s.token_hash);
        if (!Number.isInteger(data.captcha) || data.captcha !== s.captcha_answer) fail(400, 'Неверный ответ на капчу.');
        const name = string(data.name, 'Имя', 2, 50);
        const email = string(data.email, 'Электронная почта', 5, 100).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Укажите корректный адрес почты.');
        if (typeof data.password !== 'string' || data.password.length < 6 || data.password.length > 100) fail(400, 'Пароль должен содержать от 6 до 100 символов.');
        if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) fail(409, 'Такой адрес уже зарегистрирован.');
        const result = db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'user')").run(name, email, hashPassword(data.password));
        const id = Number(result.lastInsertRowid);
        newSession(req, res, id);
        return send(res, 201, { user: { id, name, email, role: 'user' } });
    }
    if (method === 'POST' && route === '/api/login') {
        const data = await body(req);
        const email = string(data.email, 'Электронная почта', 1, 100).toLowerCase();
        if (typeof data.password !== 'string' || !data.password || data.password.length > 100) fail(400, 'Введите пароль.');
        const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
        if (!user || !verifyPassword(data.password, user.password_hash)) fail(401, 'Неверная почта или пароль.');
        newSession(req, res, user.id);
        return send(res, 200, { user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    }
    if (method === 'POST' && route === '/api/logout') {
        const s = session(req);
        if (s) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(s.token_hash);
        res.setHeader('Set-Cookie', 'gamebox_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
        return send(res, 200, { ok: true });
    }
    if (method === 'GET' && route === '/api/products') {
        return send(res, 200, { products: db.prepare(productSelect + ' GROUP BY p.id ORDER BY p.id').all() });
    }
    let match = route.match(/^\/api\/products\/(\d+)$/);
    if (method === 'GET' && match) {
        const id = Number(match[1]);
        const product = getProduct(id);
        const reviews = db.prepare('SELECT r.id, r.user_id, r.rating, r.comment, r.created_at, u.name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=? ORDER BY r.created_at DESC, r.id DESC').all(id);
        return send(res, 200, { product, reviews, can_review: canReview(getUser(req)?.id, id) });
    }
    match = route.match(/^\/api\/products\/(\d+)\/reviews$/);
    if (method === 'POST' && match) {
        const user = requireUser(req);
        const productId = Number(match[1]);
        getProduct(productId);
        if (!canReview(user.id, productId)) fail(403, 'Отзыв доступен после выдачи заказа с этой игрой.');
        const data = await body(req);
        const rating = integer(data.rating, 'Оценка', 1, 5);
        const comment = string(data.comment, 'Отзыв', 3, 1000);
        db.prepare('INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?) ON CONFLICT(product_id, user_id) DO UPDATE SET rating=excluded.rating, comment=excluded.comment, created_at=CURRENT_TIMESTAMP').run(productId, user.id, rating, comment);
        return send(res, 201, { ok: true });
    }
    if (method === 'GET' && route === '/api/orders') {
        const orders = listCustomerOrders(requireUser(req).id);
        return send(res, 200, { orders, bonus_points: orders.reduce((total, order) => total + order.bonus_points, 0) });
    }
    if (method === 'POST' && route === '/api/orders') {
        return checkoutOrder(req, res);
    }
    match = route.match(/^\/api\/(cart|guest-cart)(?:\/(\d+))?$/);
    if (match && (match[2] ? ['PUT', 'DELETE'] : ['GET', 'POST']).includes(method)) {
        return handleCartRequest(req, res, method, match);
    }
    if (route.startsWith('/api/admin/')) {
        return handleAdminRequest(req, res, method, route);
    }
    fail(404, 'Маршрут не найден.');
}
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon' };
function staticFile(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Метод не поддерживается.');
    const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(PUBLIC, name);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) fail(404, 'Файл не найден.');
    const extension = path.extname(file).toLowerCase();
    if (!mime[extension]) fail(404, 'Файл не найден.');
    res.writeHead(200, { 'Content-Type': mime[extension], 'Cache-Control': name.startsWith('assets/') ? 'public, max-age=3600' : 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    return res.end(fs.readFileSync(file));
}

const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: http: data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    try {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname.startsWith('/api/')) await api(req, res, url);
        else staticFile(req, res, url);
    } catch (error) {
        if (!(error instanceof HttpError)) console.error(error);
        if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Внутренняя ошибка сервера.' });
        else res.end();
    }
});
server.listen(PORT, HOST, () => console.log('GameBox работает: http://' + HOST + ':' + server.address().port));
