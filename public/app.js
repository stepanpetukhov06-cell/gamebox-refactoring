const app = document.querySelector('#app');
const authLinks = document.querySelector('#authLinks');
const navigation = document.querySelector('#navigation');
const menuToggle = document.querySelector('#menuToggle');
const state = { user: null, products: [], cart: { items: [], total: 0, count: 0 }, redirect: '#/catalog', editId: null };
let revision = 0;
let toastTimer;
let cartBusy = false;
const orderFilters = { search: '', status: '', openId: null };
const catalogFilters = { category: 'Все игры', search: '', sort: 'default' };
const orderStatuses = { new: 'Принят', processing: 'Ждёт выдачи', completed: 'Выдан', cancelled: 'Отменён' };
const MAX_CART_QUANTITY_PER_PRODUCT = 99;
const RUBLES_PER_BONUS_POINT = 20;
const TOAST_DURATION_MS = 3500;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const formatRubles = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 }).format(value);
const stars = rating => {
    const filled = Math.max(0, Math.min(5, Math.round(rating)));
    return '★'.repeat(filled) + '☆'.repeat(5 - filled);
};
const formatDate = value => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(new Date(value.replace(' ', 'T') + 'Z'));

async function api(url, method = 'GET', data) {
    const options = { method, credentials: 'same-origin' };
    if (data !== undefined) {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(data);
    }
    const response = await fetch('/api' + url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Ошибка сервера.');
    return result;
}

function toast(message, error = false) {
    const element = document.querySelector('#toast');
    element.textContent = message;
    element.className = 'toast show' + (error ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { element.className = 'toast'; }, TOAST_DURATION_MS);
}
function navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
}
function loginRequired(after = location.hash || '#/catalog') {
    state.redirect = after;
    toast('Войдите в аккаунт, чтобы продолжить.');
    navigate('#/login');
}
function updateHeader() {
    if (state.user) {
        authLinks.innerHTML = (state.user.role === 'admin'
            ? '<a href="#/admin/orders" data-nav="admin">Админка</a>' : '') +
            '<a href="#/orders" data-nav="orders">Мои заказы</a><span class="user-name">' + escapeHtml(state.user.name) + '</span><button class="btn btn-outline btn-small" data-action="logout">Выйти</button>';
    } else authLinks.innerHTML = '<a href="#/login" data-nav="login">Войти</a><a href="#/register" class="btn btn-primary btn-small" data-nav="register">Регистрация</a>';
    document.querySelector('#cartCount').textContent = state.cart.count || 0;
    document.querySelector('.basket-link').setAttribute('aria-label', 'Корзина, товаров: ' + state.cart.count);
    const current = location.hash.split('/')[1] || 'home';
    for (const link of document.querySelectorAll('.header [data-nav]')) {
        const active = link.dataset.nav === current || (current === 'product' && link.dataset.nav === 'catalog');
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
}
const cartRoute = () => state.user ? '/cart' : '/guest-cart';
async function syncCart() {
    state.cart = await api(cartRoute());
    updateHeader();
}
function loading() { app.innerHTML = '<div class="loading">Загрузка…</div>'; }
function empty(title, description, href = '#/catalog', label = 'В каталог') {
    return '<div class="empty"><h2>' + escapeHtml(title) + '</h2><p>' + escapeHtml(description) + '</p><a class="btn btn-primary" href="' + href + '">' + escapeHtml(label) + '</a></div>';
}
function renderProductImage(product, extra = '', eager = false) {
    return '<div class="product-image ' + extra + (product.image ? '' : ' img-missing') + '">' +
        (product.image ? '<img src="' + escapeHtml(product.image) + '" alt="Коробка игры «' + escapeHtml(product.name) + '»"' + (eager ? '' : ' loading="lazy"') + '>' : '') + '</div>';
}
function rating(product) {
    return product.review_count ? '<span class="rating">★ ' + Number(product.rating).toFixed(1) + ' (' + product.review_count + ')</span>' : '';
}
function productMeta(product) {
    return '<div class="product-meta"><span class="category">' + escapeHtml(product.category) + '</span>' + rating(product) + '</div>';
}
function stockLabel(stock) {
    return stock > 0 ? 'В наличии: ' + stock + ' шт.' : 'Нет в наличии';
}
function buyButton(product, label) {
    return '<button class="btn btn-primary" data-action="add-cart" data-id="' + product.id +
        '" aria-label="' + escapeHtml(label + ': ' + product.name) + '"' +
        (product.stock > 0 ? '' : ' disabled') + '>' + label + '</button>';
}
function renderProductCard(product) {
    return '<article class="product-card"><a href="#/product/' + product.id + '" aria-label="Подробнее о ' + escapeHtml(product.name) + '">' + renderProductImage(product) + '</a>' +
        '<div class="product-body">' + productMeta(product) +
        '<h3 class="product-name"><a href="#/product/' + product.id + '">' + escapeHtml(product.name) + '</a></h3>' +
        '<p class="product-desc">' + escapeHtml(product.short_description) + '</p>' +
        '<div class="spec-line"><span>' + escapeHtml(product.players) + ' чел.</span><span>' + escapeHtml(product.duration) + '</span><span>' + escapeHtml(product.age) + '</span></div>' +
        '<p class="stock-label">' + stockLabel(product.stock) + '</p><div class="product-bottom"><span class="price">' + formatRubles(product.price) + '</span>' +
        buyButton(product, 'В корзину') + '</div></div></article>';
}
const catalogSorts = new Map([
    ['price-asc', (a, b) => a.price - b.price],
    ['price-desc', (a, b) => b.price - a.price],
    ['rating', (a, b) => b.rating - a.rating]
]);
function selectCatalogProducts(products, { category, search, sort }) {
    const q = search.toLowerCase().trim();
    const visible = products.filter(p => (category === 'Все игры' || p.category === category) &&
        (!q || [p.name, p.category, p.short_description].some(v => v.toLowerCase().includes(q))));
    const compare = catalogSorts.get(sort);
    if (compare) visible.sort(compare);
    return visible;
}
function filterCatalog(filters) {
    const products = selectCatalogProducts(state.products, filters);
    const grid = document.querySelector('#productGrid');
    if (!grid) return;
    grid.innerHTML = products.length ? products.map(renderProductCard).join('') : '<div class="empty"><h2>Игры не найдены</h2><p>Попробуйте изменить поиск или категорию.</p></div>';
    document.querySelector('#resultCount').textContent = 'Найдено игр: ' + products.length;
    for (const button of document.querySelectorAll('[data-action="filter"]')) {
        const active = button.dataset.category === filters.category;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
}
async function home(current) {
    const { products } = await api('/products');
    if (current !== revision) return;
    const featured = ['Каркассон', 'Диксит', 'UNO']
        .map(name => products.find(product => product.name === name))
        .filter(Boolean);
    app.innerHTML = `<section class="hero">
        <div class="hero-copy">
            <p class="eyebrow"><span aria-hidden="true"></span> Магазин настольных игр</p>
            <h1>Вечер<br> за одним <em>столом.</em></h1>
            <p class="hero-description">От быстрой партии в UNO до вечера за «Каркассоном». Выберите игру для семьи, друзей или двоих.</p>
            <a class="btn hero-cta" href="#/catalog">Смотреть каталог <span aria-hidden="true">↗</span></a>
        </div>
        <div class="hero-scene">
            ${featured.map((product, index) => `<a class="hero-game hero-game-${index + 1}" href="#/product/${product.id}" aria-label="${escapeHtml(product.name)}">${renderProductImage(product, '', true)}</a>`).join('')}
            <span class="hero-spark" aria-hidden="true">✦</span>
            <span class="hero-spark hero-spark-small" aria-hidden="true">✦</span>
        </div>
    </section>
    <section class="home-catalog" aria-labelledby="home-catalog-title">
        <div class="catalog-heading"><h2 id="home-catalog-title">Популярные игры</h2><a class="catalog-link" href="#/catalog">Все игры <span aria-hidden="true">↗</span></a></div>
        <div class="product-grid">${products.slice(0, 4).map(renderProductCard).join('')}</div>
    </section>`;
}
async function catalog(current, filters) {
    const data = await api('/products');
    if (current !== revision) return;
    state.products = data.products;
    const categories = ['Все игры', ...new Set(data.products.map(p => p.category))];
    if (!categories.includes(filters.category)) filters.category = 'Все игры';
    app.innerHTML = '<section><div class="page-header catalog-page-header"><div><h1 class="page-title">Каталог игр</h1><p class="subheading" id="resultCount" aria-live="polite"></p></div></div>' +
        '<div class="filters"><div class="chips">' + categories.map(c => '<button class="chip" data-action="filter" data-category="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>').join('') + '</div>' +
        '<div class="search"><input class="input" type="search" id="searchInput" placeholder="Найти игру…" value="' + escapeHtml(filters.search) + '" aria-label="Поиск игр"><select id="sortInput" aria-label="Сортировка"><option value="default">По умолчанию</option><option value="price-asc">Сначала дешевле</option><option value="price-desc">Сначала дороже</option><option value="rating">По рейтингу</option></select></div></div>' +
        '<div id="productGrid" class="product-grid"></div></section>';
    document.querySelector('#sortInput').value = filters.sort;
    document.querySelector('#searchInput').addEventListener('input', event => { filters.search = event.target.value; filterCatalog(filters); });
    document.querySelector('#sortInput').addEventListener('change', event => { filters.sort = event.target.value; filterCatalog(filters); });
    filterCatalog(filters);
}
async function productPage(id, current) {
    const { product, reviews, can_review } = await api('/products/' + id);
    if (current !== revision) return;
    const ownReview = state.user && reviews.find(r => r.user_id === state.user.id);
    const reviewForm = can_review
        ? '<h3>' + (ownReview ? 'Изменить свой отзыв' : 'Оставить отзыв') + '</h3><form id="reviewForm" data-id="' + id + '"><label class="field">Оценка<select name="rating">' + [5,4,3,2,1].map(n => '<option value="' + n + '"' + (ownReview?.rating === n ? ' selected' : '') + '>' + stars(n) + ' — ' + n + '</option>').join('') + '</select></label><label class="field">Ваше впечатление<textarea name="comment" required minlength="3" maxlength="1000" placeholder="Расскажите, что вам понравилось в игре.">' + escapeHtml(ownReview?.comment || '') + '</textarea></label><div class="form-error" role="alert"></div><button class="btn btn-primary" type="submit">' + (ownReview ? 'Сохранить отзыв' : 'Опубликовать отзыв') + '</button></form>'
        : '<h3>Отзывы о покупке</h3><p class="muted">Отзыв можно оставить после выдачи заказа с этой игрой.</p>' +
            (state.user ? '' : '<button class="btn btn-primary" data-action="login-here">Войти</button>');
    app.innerHTML = '<div class="breadcrumb"><a href="#/catalog">Каталог</a><span> / </span><span>' + escapeHtml(product.name) + '</span></div>' +
        '<section class="detail">' + renderProductImage(product) + '<div class="detail-copy">' + productMeta(product) + '<h1>' + escapeHtml(product.name) + '</h1><p>' + escapeHtml(product.short_description) + '</p>' +
        '<p class="description">' + escapeHtml(product.description) + '</p><div class="spec-grid"><div><small>Игроки</small><strong>' + escapeHtml(product.players) + '</strong></div><div><small>Длительность</small><strong>' + escapeHtml(product.duration) + '</strong></div><div><small>Возраст</small><strong>' + escapeHtml(product.age) + '</strong></div></div>' +
        '<p class="stock-label">' + stockLabel(product.stock) + '</p><div class="detail-buy"><span class="price">' + formatRubles(product.price) + '</span>' +
        buyButton(product, 'Добавить в корзину') + '</div></div></section>' +
        '<h2 class="section-title">Отзывы покупателей (' + reviews.length + ')</h2><section class="review-layout"><div class="panel">' +
        (reviews.length ? reviews.map(r => '<article class="review-item"><div class="review-header"><div><strong>' + escapeHtml(r.name) + '</strong><div class="review-date">' + formatDate(r.created_at) + '</div></div><span class="stars" aria-label="Оценка: ' + r.rating + ' из 5">' + stars(r.rating) + '</span></div><p>' + escapeHtml(r.comment) + '</p></article>').join('') : '<p class="muted">Пока нет отзывов. Ваш может стать первым.</p>') +
        '</div><div class="panel review-form">' + reviewForm + '</div></section>';
}
function summaryTotal(total) {
    return '<div class="summary-line summary-total"><span>Итого</span><strong class="price">' + formatRubles(total) + '</strong></div>';
}
async function cartPage(current) {
    await syncCart();
    if (current !== revision) return;
    const { items, total, count } = state.cart;
    app.innerHTML = '<div class="page-header"><div><h1 class="page-title">Корзина</h1><p class="subheading">Выбрано товаров: ' + count + '</p></div><a class="btn btn-outline" href="#/catalog">Продолжить покупки</a></div>' +
        (items.length ? '<div class="cart-layout"><div class="cart-list">' + items.map(p => '<article class="panel cart-item"><a href="#/product/' + p.id + '">' + renderProductImage(p) + '</a><div><h3><a href="#/product/' + p.id + '">' + escapeHtml(p.name) + '</a></h3><p class="muted">' + escapeHtml(p.category) + '</p><p>' + formatRubles(p.price) + ' / шт.</p><p class="stock-label">' + stockLabel(p.stock) + '</p></div><div class="cart-controls"><strong>' + formatRubles(p.subtotal) + '</strong><div class="cart-quantity"><button aria-label="Уменьшить количество" data-action="quantity" data-id="' + p.id + '" data-quantity="' + (p.quantity - 1) + '"' + (p.quantity === 1 ? ' disabled' : '') + '>−</button><strong>' + p.quantity + '</strong><button aria-label="Увеличить количество" data-action="quantity" data-id="' + p.id + '" data-quantity="' + (p.quantity + 1) + '"' + (p.quantity >= Math.min(MAX_CART_QUANTITY_PER_PRODUCT, p.stock) ? ' disabled' : '') + '>+</button></div><button class="btn btn-danger btn-small" data-action="remove-cart" data-id="' + p.id + '">Удалить</button></div></article>').join('') +
        '</div><aside class="panel summary"><h2>Ваш заказ</h2><div class="summary-line"><span>Товаров</span><strong>' + count + '</strong></div>' + summaryTotal(total) + '<a class="btn btn-primary" href="#/checkout">Оформить заказ</a></aside></div>' :
        empty('Корзина пуста', 'Выберите настольную игру в каталоге.'));
}
async function checkoutPage(current) {
    await syncCart();
    if (current !== revision) return;
    const { items, total } = state.cart;
    if (!items.length) {
        app.innerHTML = empty('Корзина пуста', 'Добавьте игры перед оформлением заказа.');
        return;
    }
    if (items.some(item => item.quantity > item.stock)) {
        app.innerHTML = empty('Проверьте количество', 'Остатки изменились. Уменьшите количество игр в корзине.', '#/cart', 'Вернуться в корзину');
        return;
    }
    app.innerHTML = `<div class="breadcrumb"><a href="#/cart">Корзина</a><span aria-hidden="true">/</span><span>Оформление</span></div>
        <div class="page-header"><h1 class="page-title">Оформление заказа</h1></div>
        <div class="cart-layout">
            <section class="panel"><form id="checkoutForm" data-total="${total}">
                <h2>Контактные данные</h2>
                <p class="muted">Заказ сохранится в GameBox. Оплата и доставка в демонстрационной версии не выполняются.</p>
                <label class="field">Ваше имя<input name="name" class="input" required minlength="2" maxlength="50" autocomplete="name" value="${escapeHtml(state.user?.name)}"></label>
                <label class="field">Электронная почта<input type="email" name="email" class="input" required maxlength="100" autocomplete="email" value="${escapeHtml(state.user?.email)}"></label>
                <div class="form-error" role="alert"></div>
                <button class="btn btn-primary" type="submit">Подтвердить заказ</button>
            </form></section>
            <aside class="panel summary"><h2>Ваш заказ</h2>
                ${items.map(item => `<div class="summary-line"><span>${escapeHtml(item.name)} × ${item.quantity}</span><strong>${formatRubles(item.subtotal)}</strong></div>`).join('')}
                ${summaryTotal(total)}
            </aside>
        </div>`;
}
async function captcha() {
    const target = document.querySelector('#captchaQuestion');
    if (!target) return;
    target.textContent = 'Загрузка…';
    try { target.textContent = (await api('/captcha')).question; }
    catch (error) { target.textContent = 'Ошибка'; toast(error.message, true); }
}
function authPage(isRegister) {
    if (state.user) {
        app.innerHTML = empty('Вы уже вошли в аккаунт', 'Здравствуйте, ' + state.user.name + '!');
        return;
    }
    const form = isRegister ? {
        id: 'registerForm',
        title: 'Регистрация',
        description: 'Создайте аккаунт, чтобы покупать игры и оставлять отзывы.',
        nameField: '<label class="field">Ваше имя<input name="name" class="input" required minlength="2" maxlength="50" autocomplete="name" placeholder="Ваше имя"></label>',
        passwordMinLength: 6,
        passwordAutocomplete: 'new-password',
        passwordPlaceholder: 'Минимум 6 символов',
        extraFields: '<label class="field">Подтвердите пароль<input type="password" name="confirm" class="input" required minlength="6" maxlength="100" autocomplete="new-password"></label>' +
            '<div class="field">Проверка безопасности<div class="captcha"><span id="captchaQuestion">Загрузка…</span><button type="button" class="btn btn-outline btn-small" data-action="captcha">Обновить</button></div></div>' +
            '<label class="field">Решите пример<input name="captcha" type="number" class="input" required min="0" max="30" placeholder="Ответ"></label>',
        submitLabel: 'Создать аккаунт',
        footer: 'Уже есть аккаунт? <a href="#/login">Войти</a>'
    } : {
        id: 'loginForm',
        title: 'Вход в аккаунт',
        description: 'Войдите, чтобы продолжить покупки.',
        nameField: '',
        passwordMinLength: 1,
        passwordAutocomplete: 'current-password',
        passwordPlaceholder: 'Ваш пароль',
        extraFields: '',
        submitLabel: 'Войти',
        footer: 'Нет аккаунта? <a href="#/register">Зарегистрироваться</a>'
    };
    app.innerHTML = '<section class="panel form-box"><h1>' + form.title + '</h1><p>' + form.description +
        '</p><form id="' + form.id + '">' + form.nameField +
        '<label class="field">Электронная почта<input type="email" name="email" class="input" required maxlength="100" autocomplete="email" placeholder="name@example.com"></label>' +
        '<label class="field">Пароль<input type="password" name="password" class="input" required minlength="' + form.passwordMinLength +
        '" maxlength="100" autocomplete="' + form.passwordAutocomplete + '" placeholder="' + form.passwordPlaceholder + '"></label>' +
        form.extraFields + '<div class="form-error" role="alert"></div><button type="submit" class="btn btn-primary">' +
        form.submitLabel + '</button><p class="form-foot">' + form.footer + '</p></form></section>';
    if (isRegister) captcha();
}
function adminForm(product = {}) {
    const editing = Boolean(product.id);
    const rules = PRODUCT_FIELD_RULES;
    const field = (name, label, value, attrs = '') => '<label class="field">' + label + '<input class="input" name="' + name + '" value="' + escapeHtml(value ?? '') + '" ' + attrs + '></label>';
    return '<h2>' + (editing ? 'Редактирование игры' : 'Добавить игру') + '</h2><form id="productForm" data-id="' + (product.id || '') + '" data-stock="' + (product.stock ?? 0) + '">' +
        field('name', 'Название', product.name, `required minlength="${rules.name.minLength}" maxlength="${rules.name.maxLength}"`) +
        '<div class="form-row">' + field('category', 'Категория', product.category, `required minlength="${rules.category.minLength}" maxlength="${rules.category.maxLength}"`) + field('price', 'Цена, ₽', product.price, `type="number" min="${rules.price.min}" max="${rules.price.max}" required`) + '</div>' +
        `<label class="field">Краткое описание<textarea name="short_description" required minlength="${rules.short_description.minLength}" maxlength="${rules.short_description.maxLength}">` + escapeHtml(product.short_description || '') + '</textarea></label>' +
        `<label class="field">Подробное описание<textarea name="description" required minlength="${rules.description.minLength}" maxlength="${rules.description.maxLength}">` + escapeHtml(product.description || '') + '</textarea></label>' +
        '<div class="form-row">' + field('players', 'Количество игроков', product.players, `required maxlength="${rules.players.maxLength}" placeholder="2–4"`) + field('age', 'Возраст', product.age, `required maxlength="${rules.age.maxLength}" placeholder="8+"`) + '</div>' +
        field('duration', 'Длительность', product.duration, `required maxlength="${rules.duration.maxLength}" placeholder="30 мин"`) +
        field('stock', 'Остаток на складе, шт.', product.stock ?? 0, `type="number" min="${rules.stock.min}" max="${rules.stock.max}" required`) +
        field('image', 'Ссылка или путь к фото', product.image, `maxlength="${rules.image.maxLength}" placeholder="/assets/game-1.jpg"`) +
        '<div class="form-error" role="alert"></div><div class="form-actions"><button type="submit" class="btn btn-primary">' + (editing ? 'Сохранить изменения' : 'Создать товар') + '</button>' + (editing ? '<button type="button" class="btn btn-outline" data-action="new-product">Отмена</button>' : '') + '</div></form>';
}
function adminNav(active) {
    return '<nav class="order-tabs" aria-label="Разделы админки">' +
        [['orders', 'Заказы', '#/admin/orders'], ['products', 'Каталог', '#/admin']]
            .map(([id, label, href]) => '<a class="btn btn-' + (active === id ? 'primary' : 'outline') + '" href="' + href + '"' + (active === id ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') + '</nav>';
}

function renderOrderCustomer(order) {
    return `
        <div class="order-customer"><strong>${escapeHtml(order.customer_name)}</strong>
        <span>${escapeHtml(order.customer_email)}</span>
        <small>${order.user_id ? 'Аккаунт №' + order.user_id + ' · ' + escapeHtml(order.account_email) : 'Гостевой заказ'}</small></div>`;
}

function renderOrderStatusForm(order) {
    if (!order.allowed_statuses.length) return '';
    return `
        <form class="order-status-form" data-id="${order.id}" data-previous-status="${order.status}">
            <label class="field">Новый статус<select name="status" required>
                <option value="">Выберите статус</option>
                ${order.allowed_statuses.map(value => '<option value="' + value + '">' + orderStatuses[value] + '</option>').join('')}
            </select></label>
            <button type="submit" class="btn btn-primary">Сохранить</button>
            <p class="form-error" role="alert"></p>
        </form>`;
}

function orderCard(order, admin) {
    const customer = admin ? renderOrderCustomer(order) : '';
    const statusForm = admin ? renderOrderStatusForm(order) : '';
    return `<details class="panel order-card"${admin && orderFilters.openId === order.id ? ' open' : ''}>
        <summary><div><h2>Заказ №${order.id}</h2><p class="muted">${formatDate(order.created_at)}</p></div>
            ${customer}<span class="order-status status-${escapeHtml(order.status)}">${escapeHtml(orderStatuses[order.status])}</span>
            <strong class="order-total">${formatRubles(order.total)}</strong></summary>
        <div class="order-details"><h3>Состав заказа</h3>
            <ul>${order.items.map(item => `<li><span><strong>${escapeHtml(item.name)}</strong><small>${item.quantity} шт. × ${formatRubles(item.price)}</small></span><strong>${formatRubles(item.quantity * item.price)}</strong></li>`).join('')}</ul>
            ${order.bonus_points > 0 ? '<p class="stock-label">Начислено баллов: ' + order.bonus_points + '</p>' : ''}
            ${statusForm}</div></details>`;
}

function bindAdminOrderFilters(orders, list) {
    const search = document.querySelector('#orderSearch');
    const filter = document.querySelector('#orderFilter');
    filter.value = orderFilters.status;
    const showOrders = () => {
        orderFilters.search = search.value;
        orderFilters.status = filter.value;
        const query = search.value.trim().toLowerCase().replace(/^#|^№/, '').trim();
        const visible = orders.filter(order => (!filter.value || order.status === filter.value) &&
            (!query || [String(order.id), order.customer_name, order.customer_email, order.account_email]
                .some(value => value?.toLowerCase().includes(query))));
        document.querySelector('#orderCount').textContent = 'Найдено заказов: ' + visible.length;
        list.innerHTML = visible.length ? visible.map(order => orderCard(order, true)).join('')
            : '<div class="empty"><h2>' + (orders.length ? 'Заказы не найдены' : 'Заказов пока нет') + '</h2></div>';
    };
    search.addEventListener('input', showOrders);
    filter.addEventListener('change', showOrders);
    showOrders();
}

async function ordersPage(current, admin = false) {
    if (!state.user || (admin && state.user.role !== 'admin')) {
        const href = admin ? '#/admin/orders' : '#/orders';
        if (!state.user) state.redirect = href;
        app.innerHTML = state.user
            ? empty('Доступ ограничен', 'Управлять заказами может только администратор.')
            : empty('Войдите в аккаунт', 'Для просмотра заказов нужен вход.', '#/login', 'Войти');
        return;
    }
    const { orders, bonus_points } = await api(admin ? '/admin/orders' : '/orders');
    if (current !== revision) return;
    app.innerHTML = `${admin ? adminNav('orders') : ''}
        <header class="page-header"><div><h1 class="page-title">${admin ? 'Управление заказами' : 'Мои заказы'}</h1>
        <p class="subheading">${admin ? 'Заказы покупателей и статусы обработки' : 'История покупок и статусы заказов'}</p></div></header>
        ${admin ? `<div class="panel order-filters">
            <label class="field">Поиск по заказам<input class="input" type="search" id="orderSearch" placeholder="Номер, имя или почта" value="${escapeHtml(orderFilters.search)}"></label>
            <label class="field">Статус<select id="orderFilter"><option value="">Все статусы</option>
            ${Object.entries(orderStatuses).map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('')}</select></label>
            <p id="orderCount" class="muted" aria-live="polite"></p>
        </div>` : `<section class="panel bonus-panel"><h2>Бонусные баллы <strong>${bonus_points}</strong></h2>
        <p class="muted">За каждые ${RUBLES_PER_BONUS_POINT} ₽ выданного заказа начисляется 1 балл.</p></section>`}<div class="order-list" id="orderList"></div>`;
    const list = document.querySelector('#orderList');
    if (!admin) {
        list.innerHTML = orders.length ? orders.map(order => orderCard(order, false)).join('')
            : empty('Заказов пока нет', 'Здесь появятся заказы, оформленные после входа в аккаунт.');
        return;
    }
    bindAdminOrderFilters(orders, list);
}

async function adminPage(current) {
    if (state.user?.role !== 'admin') {
        app.innerHTML = empty('Доступ ограничен', 'Управлять каталогом может только администратор.');
        return;
    }
    const { products } = await api('/products');
    if (current !== revision) return;
    state.products = products;
    const selected = products.find(p => p.id === state.editId);
    app.innerHTML = adminNav('products') + '<div class="page-header"><div><h1 class="page-title">Управление каталогом</h1><p class="subheading">Добавление, редактирование и удаление игр</p></div><button class="btn btn-primary" data-action="new-product">+ Добавить игру</button></div>' +
        '<div class="admin-layout"><section class="panel"><div class="admin-heading"><h2>Товары (' + products.length + ')</h2></div><div class="admin-items">' +
        (products.length ? products.map(p => '<article class="admin-item">' + renderProductImage(p) + '<div><h3>' + escapeHtml(p.name) + '</h3><small>ID ' + p.id + ' · ' + escapeHtml(p.category) + ' · ' + formatRubles(p.price) + ' · ' + stockLabel(p.stock) + '</small></div><div class="admin-actions"><button class="btn btn-outline btn-small" data-action="edit-product" data-id="' + p.id + '">Изменить</button><button class="btn btn-danger btn-small" data-action="delete-product" data-id="' + p.id + '">Удалить</button></div></article>').join('') : '<p class="muted">Товаров пока нет.</p>') +
        '</div></section><section class="panel admin-form" id="adminForm">' + adminForm(selected) + '</section></div>';
}
async function render() {
    const current = ++revision;
    const [page, id] = (location.hash || '#/home').slice(2).split('/');
    updateHeader();
    loading();
    try {
        switch (page) {
            case '':
            case 'home':
                await home(current);
                break;
            case 'catalog':
                await catalog(current, catalogFilters);
                break;
            case 'cart':
                await cartPage(current);
                break;
            case 'checkout':
                await checkoutPage(current);
                break;
            case 'login':
            case 'register':
                authPage(page === 'register');
                break;
            case 'orders':
                await ordersPage(current);
                break;
            case 'admin':
                if (id === 'orders') await ordersPage(current, true);
                else await adminPage(current);
                break;
            case 'product':
                if (/^\d+$/.test(id || '')) {
                    await productPage(Number(id), current);
                    break;
                }
                // Invalid product IDs use the same not-found page as unknown routes.
            default:
                app.innerHTML = empty('Страница не найдена', 'Вернитесь в каталог игр.');
        }
    } catch (error) {
        if (current === revision) app.innerHTML = empty('Не удалось загрузить страницу', error.message);
    }
}

document.addEventListener('error', event => {
    if (event.target.tagName === 'IMG') {
        event.target.parentElement.classList.add('img-missing');
        event.target.hidden = true;
    }
}, true);
menuToggle.addEventListener('click', () => {
    const open = navigation.classList.toggle('open');
    menuToggle.setAttribute('aria-expanded', String(open));
});
window.addEventListener('hashchange', () => {
    navigation.classList.remove('open');
    menuToggle.setAttribute('aria-expanded', 'false');
    window.scrollTo(0, 0);
    render();
});
document.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    const id = Number(button.dataset.id);
    if (action === 'filter') { catalogFilters.category = button.dataset.category; filterCatalog(catalogFilters); return; }
    if (action === 'captcha') { captcha(); return; }
    if (action === 'login-here') { loginRequired(); return; }
    if (action === 'edit-product' || action === 'new-product') {
        state.editId = action === 'edit-product' ? id : null;
        const selected = state.products.find(p => p.id === state.editId);
        document.querySelector('#adminForm').innerHTML = adminForm(selected);
        document.querySelector('#adminForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
    }
    const changesCart = ['add-cart', 'quantity', 'remove-cart'].includes(action);
    if (changesCart && cartBusy) return;
    if (changesCart) cartBusy = true;
    button.disabled = true;
    try {
        if (action === 'add-cart') {
            state.cart = await api(cartRoute(), 'POST', { product_id: id, quantity: 1 });
            updateHeader();
            toast('Игра добавлена в корзину');
            if (location.hash === '#/cart') await render();
        } else if (action === 'quantity') {
            state.cart = await api(cartRoute() + '/' + id, 'PUT', { quantity: Number(button.dataset.quantity) });
            updateHeader(); await render();
        } else if (action === 'remove-cart') {
            state.cart = await api(cartRoute() + '/' + id, 'DELETE');
            updateHeader(); await render(); toast('Игра удалена из корзины.');
        } else if (action === 'logout') {
            await api('/logout', 'POST');
            Object.assign(orderFilters, { search: '', status: '', openId: null });
            state.user = null; state.editId = null; state.redirect = '#/catalog';
            await syncCart(); navigate('#/catalog'); toast('Вы вышли из аккаунта.');
        } else if (action === 'delete-product') {
            const product = state.products.find(p => p.id === id);
            if (!confirm('Удалить игру «' + product.name + '»? Её отзывы и позиции в корзинах также будут удалены.')) return;
            await api('/admin/products/' + id, 'DELETE');
            state.editId = null; await render(); toast('Игра удалена.');
        }
    } catch (error) { toast(error.message, true); }
    finally {
        button.disabled = false;
        if (changesCart) cartBusy = false;
    }
});
async function submitOrderStatus(form, data) {
    await api('/admin/orders/' + form.dataset.id + '/status', 'PATCH', {
        status: data.status,
        previousStatus: form.dataset.previousStatus
    });
    orderFilters.openId = Number(form.dataset.id);
    if (form.isConnected) await render();
    toast('Статус заказа обновлён.');
}

async function submitAccountForm(form, data) {
    const isRegister = form.id === 'registerForm';
    if (isRegister && data.password !== data.confirm) throw new Error('Пароли не совпадают.');
    if (isRegister) { data.captcha = Number(data.captcha); delete data.confirm; }
    const result = await api(isRegister ? '/register' : '/login', 'POST', data);
    state.user = result.user;
    await syncCart();
    const redirect = state.redirect;
    state.redirect = '#/catalog';
    navigate(state.user.role === 'admin' && redirect === '#/catalog' ? '#/admin/orders' : redirect);
    toast(isRegister ? 'Аккаунт создан!' : 'Добро пожаловать, ' + state.user.name + '!');
}

async function submitCheckout(form, data) {
    const { order } = await api('/orders', 'POST', { ...data, total: Number(form.dataset.total) });
    state.cart = { items: [], count: 0, total: 0 };
    updateHeader();
    if (form.isConnected) {
        app.innerHTML = state.user
            ? empty('Заказ №' + order.id + ' оформлен', 'Сумма заказа — ' + formatRubles(order.total) + '.', '#/orders', 'Мои заказы')
            : empty('Заказ №' + order.id + ' оформлен', 'Сумма заказа — ' + formatRubles(order.total) + '.');
        app.focus();
    } else toast('Заказ №' + order.id + ' оформлен');
}

async function submitReview(form, data) {
    await api('/products/' + form.dataset.id + '/reviews', 'POST', { rating: Number(data.rating), comment: data.comment });
    toast('Отзыв сохранён.'); await render();
}

async function submitProduct(form, data) {
    const id = form.dataset.id;
    data.price = Number(data.price);
    data.stock = Number(data.stock);
    const previousStock = Number(form.dataset.stock);
    if (id && data.stock === previousStock) delete data.stock;
    else if (id) data.previous_stock = previousStock;
    await api('/admin/products' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', data);
    state.editId = null; await render(); toast(id ? 'Изменения сохранены.' : 'Игра добавлена в каталог.');
}

document.addEventListener('submit', async event => {
    const form = event.target;
    const statusForm = form.matches('.order-status-form');
    if (!statusForm && !['registerForm', 'loginForm', 'reviewForm', 'productForm', 'checkoutForm'].includes(form.id)) return;
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (submit.disabled) return;
    const errorBox = form.querySelector('.form-error');
    errorBox.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    try {
        if (statusForm) {
            await submitOrderStatus(form, data);
        } else if (form.id === 'loginForm' || form.id === 'registerForm') {
            await submitAccountForm(form, data);
        } else if (form.id === 'checkoutForm') {
            await submitCheckout(form, data);
        } else if (form.id === 'reviewForm') {
            await submitReview(form, data);
        } else {
            await submitProduct(form, data);
        }
    } catch (error) {
        errorBox.textContent = error.message;
        if (form.id === 'registerForm') { form.elements.captcha.value = ''; await captcha(); }
    } finally { submit.disabled = false; }
});

(async () => {
    try {
        state.user = (await api('/me')).user;
        await syncCart();
    } catch (error) { toast(error.message, true); }
    await render();
})();
