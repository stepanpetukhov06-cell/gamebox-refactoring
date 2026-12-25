const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return salt + ':' + hash;
}

function verifyPassword(password, stored) {
    const [salt, hash] = stored.split(':');
    if (!salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

const demoProducts = [
    {
        name: 'UNO',
        category: 'Карточные игры',
        short_description: 'Яркая карточная игра для друзей и семьи: избавьтесь от всех карт первым.',
        description: 'Классическая игра с простыми правилами. Игроки по очереди выкладывают карты подходящего цвета или числа, используют специальные карты и стараются первыми освободиться от всех карт на руках. Подходит для быстрых партий дома и в компании.',
        price: 790,
        players: '2–10',
        duration: '15–30 мин',
        age: '7+',
        image: '/assets/uno.jpg'
    },
    {
        name: 'Мафия',
        category: 'Для компании',
        short_description: 'Психологическая игра с тайными ролями, обсуждениями и неожиданными поворотами.',
        description: 'Участники получают скрытые роли мирных жителей и мафии. Днём они обсуждают подозрения и голосуют, ночью выполняют действия своих персонажей. Чтобы победить, понадобится наблюдательность, убедительность и умение читать других игроков.',
        price: 690,
        players: '6–16',
        duration: '30 мин',
        age: '12+',
        image: '/assets/mafia.jpg'
    },
    {
        name: 'Монополия',
        category: 'Стратегии',
        short_description: 'Классическая экономическая игра о недвижимости, сделках и управлении деньгами.',
        description: 'В классическом издании Hasbro вы покупаете участки, строите дома и отели, а также получаете арендную плату. Игрокам предстоит принимать финансовые решения и соперничать за влияние на игровом поле. Отличный выбор для семейного вечера.',
        price: 2990,
        players: '2–6',
        duration: '60–120 мин',
        age: '8+',
        image: '/assets/monopoly.jpg'
    },
    {
        name: 'Дженга',
        category: 'Семейные',
        short_description: 'Проверьте ловкость и выдержку, вынимая бруски из деревянной башни.',
        description: 'Игроки по очереди вытаскивают деревянный брусок из башни и помещают его наверх. С каждым ходом конструкция становится менее устойчивой. Побеждает тот, кто сумеет сохранить башню до хода соперника. Правила легко объяснить даже новичкам.',
        price: 1590,
        players: '1+',
        duration: '10–20 мин',
        age: '6+',
        image: '/assets/jenga.jpg'
    },
    {
        name: 'Имаджинариум',
        category: 'Для компании',
        short_description: 'Угадывайте ассоциации друзей по необычным иллюстрированным карточкам.',
        description: 'Игра на воображение и ассоциации. Ведущий описывает выбранную иллюстрацию, остальные участники подбирают собственные подходящие карты, а затем стараются угадать исходную. В базовом наборе авторские иллюстрации и фигурки крылатых слонов для подсчёта очков.',
        price: 2490,
        players: '4–7',
        duration: 'от 30 мин',
        age: '12+',
        image: '/assets/imaginarium.jpg'
    },
    {
        name: 'Каркассон',
        category: 'Стратегии',
        short_description: 'Создавайте средневековый ландшафт из плиток, строя города и дороги.',
        description: 'Игроки добавляют новые участки на общее игровое поле, размещают фигурки на дорогах, в городах и монастырях и получают очки за завершённые объекты. Каждый ход открывает новые возможности для тактических решений.',
        price: 2290,
        players: '2–5',
        duration: '30–45 мин',
        age: '7+',
        image: '/assets/carcassonne.webp'
    },
    {
        name: 'Шахматы',
        category: 'Классические',
        short_description: 'Классическая интеллектуальная игра для двух игроков.',
        description: 'Складной набор BOXO от SUCK UK для игры дома и в поездках. Развивайте фигуры, продумывайте комбинации, защищайте своего короля и стремитесь поставить мат противнику. Игра подходит для начинающих и опытных шахматистов.',
        price: 1690,
        players: '2',
        duration: '15–60 мин',
        age: '6+',
        image: '/assets/chess.jpg'
    },
    {
        name: 'Диксит',
        category: 'Для компании',
        short_description: 'Творческая игра на ассоциации с атмосферными иллюстрациями.',
        description: 'Каждый раунд один из игроков придумывает подсказку к своей карте. Остальные предлагают подходящие иллюстрации и голосуют за ту, которую считают загадочной картой ведущего. Игра развивает воображение и помогает лучше узнать друзей.',
        price: 2690,
        players: '3–8',
        duration: '30 мин',
        age: '8+',
        image: '/assets/dixit.jpg'
    }
];

const legacyProductImages = [
    {
        name: 'UNO',
        image: 'https://www.meine-schulkiste.de/media/image/8e/25/82/Kartenspiel-UNO-Original_600x600.jpg',
        players: '2–10',
        duration: '15–30 мин',
        age: '7+'
    },
    {
        name: 'Мафия',
        image: 'https://i-igrushki.ru/upload/iblock/93f/rvdcd60p7p2bi1z6xu5b9gsoh373n09r.jpg',
        players: '6–16',
        duration: '30–60 мин',
        age: '12+'
    },
    {
        name: 'Монополия',
        image: 'https://image.smythstoys.com/original/800/desktop/159141.jpg',
        players: '2–6',
        duration: '60–120 мин',
        age: '8+'
    },
    {
        name: 'Дженга',
        image: 'https://www.therange.co.uk/media/6/4/1658688795_12_8396.jpg',
        players: '1+',
        duration: '10–20 мин',
        age: '6+'
    },
    {
        name: 'Имаджинариум',
        image: 'https://storage.mrgeek.ru/rjKUAqvrkxj_EXyVDaSCuP_Hu6oNXVDCA599vJFP_14/fit/505/505/no/1/aHR0cHM6Ly9tcmdlZWsucnUvaW1hZ2VzL3Byb2R1Y3RfcGljdHVyZXNfbmV3LzEyMDAwLzEyOTAwLzEyOTA1L3Byb2R1Y3RfcGljdHVyZXMvb3JpZ2luYWwvMTI5MDUtMS5qcGc.jpg',
        players: '4–7',
        duration: '30–45 мин',
        age: '12+'
    },
    {
        name: 'Каркассон',
        image: 'https://hobbygames.ru/image/data/HobbyWorld/Karkasson/2022/carcassonne_2022_00.jpg',
        players: '2–5',
        duration: '35–45 мин',
        age: '7+'
    },
    {
        name: 'Шахматы',
        image: 'https://www.ymimports.com/cdn/shop/files/tournament-no_-6-staunton-chess-set-20_75-x-20_30-wegiel-2_1024x1024.jpg?v=1754783527',
        players: '2',
        duration: '15–60 мин',
        age: '6+'
    },
    {
        name: 'Диксит',
        image: 'https://hobbygames.kz/image/cache/hobbygames_beta/data/Style_Jizny/Dixit_2021/Dixit-1024x1024-wm.jpg',
        players: '3–6',
        duration: '30 мин',
        age: '8+'
    }
];

function localizeCatalogImages(db) {
    const update = db.prepare(`UPDATE products
        SET image = ?,
            players = CASE WHEN players = ? THEN ? ELSE players END,
            duration = CASE WHEN duration = ? THEN ? ELSE duration END,
            age = CASE WHEN age = ? THEN ? ELSE age END
        WHERE image = ? AND name = ?`);
    db.exec('BEGIN');
    try {
        const productsByName = new Map(demoProducts.map(product => [product.name, product]));
        for (const legacy of legacyProductImages) {
            const product = productsByName.get(legacy.name);
            if (!product) throw new Error('Unknown legacy product: ' + legacy.name);
            update.run(
                product.image, legacy.players, product.players,
                legacy.duration, product.duration, legacy.age, product.age, legacy.image, legacy.name
            );
        }
        db.prepare("INSERT INTO settings (key, value) VALUES ('local_catalog_images', '1')").run();
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function openDatabase(filename = process.env.DB_PATH || path.join(__dirname, 'data', 'gamebox.sqlite')) {
    if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
    const db = new DatabaseSync(filename);
    db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('BEGIN IMMEDIATE');
    try {
        const columns = db.prepare('PRAGMA table_info(orders)').all();
        if (!columns.some(column => column.name === 'status')) {
            db.exec("ALTER TABLE orders ADD COLUMN status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'processing', 'completed', 'cancelled'))");
        }
        if (!columns.some(column => column.name === 'stock_reserved')) {
            db.exec('ALTER TABLE orders ADD COLUMN stock_reserved INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved IN (0, 1))');
        }
        if (!db.prepare('PRAGMA table_info(products)').all().some(column => column.name === 'stock')) {
            db.exec('ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 20 CHECK (stock >= 0)');
        }
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (!db.prepare("SELECT value FROM settings WHERE key='seeded'").get()) {
        db.exec('BEGIN');
        try {
            const adminEmail = process.env.ADMIN_EMAIL || 'admin@gamebox.local';
            const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
            db.prepare('INSERT OR IGNORE INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run('Администратор', adminEmail.toLowerCase(), hashPassword(adminPassword), 'admin');
            const add = db.prepare('INSERT INTO products (name, category, short_description, description, price, players, duration, age, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
            for (const product of demoProducts) {
                add.run(
                    product.name, product.category, product.short_description, product.description,
                    product.price, product.players, product.duration, product.age, product.image
                );
            }
            db.prepare("INSERT INTO settings (key, value) VALUES ('seeded', '1')").run();
            db.exec('COMMIT');
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
    if (!db.prepare("SELECT value FROM settings WHERE key='local_catalog_images'").get()) localizeCatalogImages(db);
    return db;
}

module.exports = { openDatabase, hashPassword, verifyPassword };

