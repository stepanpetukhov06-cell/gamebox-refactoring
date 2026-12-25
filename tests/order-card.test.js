const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const client = new vm.Script(
    fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'),
    { filename: 'public/app.js' }
);

function renderOrder(overrides = {}, { admin = false, openId = null } = {}) {
    const context = vm.createContext({
        document: { querySelector: () => ({ addEventListener() {} }), addEventListener() {} },
        window: { addEventListener() {} },
        // Suspend application startup at its first API request. Rendering a card needs no server.
        fetch: () => new Promise(() => {})
    });
    client.runInContext(context);
    const { orderCard, orderFilters } = vm.runInContext('({ orderCard, orderFilters })', context);
    orderFilters.openId = openId;
    return orderCard({
        id: 17,
        status: 'new',
        created_at: '2026-01-15 12:00:00',
        total: 750,
        items: [{ name: 'Уно', quantity: 2, price: 250 }, { name: 'Шахматы', quantity: 1, price: 250 }],
        bonus_points: 0,
        ...overrides
    }, admin);
}

test('покупатель видит номер, статус и сумму заказа', () => {
    const html = renderOrder();
    assert.match(html, /Заказ №17/);
    assert.match(html, /class="order-status status-new">Принят/);
    assert.match(html, /class="order-total">750\s*₽/);
});

test('покупатель видит позиции, количество и сумму по позиции', () => {
    const html = renderOrder();
    assert.match(html, /<strong>Уно<\/strong><small>2 шт\. × 250\s*₽<\/small><\/span><strong>500\s*₽/);
    assert.match(html, /<strong>Шахматы<\/strong>/);
});

test('покупателю не показываются личные данные и форма администратора', () => {
    const html = renderOrder({ customer_name: 'Покупатель', allowed_statuses: ['processing'] });
    assert.doesNotMatch(html, /order-customer|order-status-form|Покупатель/);
});

test('карточка покупателя остаётся закрытой при совпадении с открытой карточкой администратора', () => {
    assert.match(renderOrder({}, { openId: 17 }), /<details class="panel order-card">/);
});

test('в карточке показываются начисленные баллы', () => {
    assert.match(renderOrder({ bonus_points: 37 }), /Начислено баллов: 37/);
});

test('если начислено ноль баллов, блок с баллами отсутствует', () => {
    assert.doesNotMatch(renderOrder({ bonus_points: 0 }), /Начислено баллов/);
});

test('администратор видит данные и номер аккаунта, HTML в имени экранируется', () => {
    const html = renderOrder({
        customer_name: '<Имя>',
        customer_email: 'buyer@example.test',
        user_id: 3,
        account_email: 'account@example.test',
        allowed_statuses: []
    }, { admin: true });
    assert.match(html, /&lt;Имя&gt;/);
    assert.match(html, /buyer@example\.test/);
    assert.match(html, /Аккаунт №3 · account@example\.test/);
});

test('заказ без аккаунта отмечается как гостевой', () => {
    const html = renderOrder({ user_id: null, allowed_statuses: [] }, { admin: true });
    assert.match(html, /Гостевой заказ/);
    assert.doesNotMatch(html, /Аккаунт №|order-status-form/);
});

test('форма администратора содержит только допустимые статусы и текущий статус заказа', () => {
    const html = renderOrder({ allowed_statuses: ['processing', 'cancelled'] }, { admin: true });
    assert.match(html, /class="order-status-form" data-id="17" data-previous-status="new"/);
    assert.match(html, /<option value="processing">Ждёт выдачи<\/option>/);
    assert.match(html, /<option value="cancelled">Отменён<\/option>/);
    assert.doesNotMatch(html, /<option value="completed">/);
});

test('выбранная карточка администратора открыта, остальные закрыты', () => {
    const order = { allowed_statuses: [] };
    assert.match(renderOrder(order, { admin: true, openId: 17 }), /<details class="panel order-card" open>/);
    assert.match(renderOrder(order, { admin: true, openId: 18 }), /<details class="panel order-card">/);
});
