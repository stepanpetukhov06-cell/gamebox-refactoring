const MAX_CART_QUANTITY_PER_PRODUCT = 99;

class Cart {
    #db;
    #table;
    #ownerColumn;
    #owner;

    constructor(db, owner, isGuest) {
        this.#db = db;
        this.#table = isGuest ? 'guest_cart_items' : 'cart_items';
        this.#ownerColumn = isGuest ? 'session_key' : 'user_id';
        this.#owner = owner;
    }

    static forAccount(db, userId) {
        return new Cart(db, userId, false);
    }

    static forGuest(db, sessionKey) {
        return new Cart(db, sessionKey, true);
    }

    static mergeGuestIntoAccount(db, sessionKey, userId) {
        db.prepare(`INSERT INTO cart_items (user_id, product_id, quantity)
            SELECT ?, product_id, quantity FROM guest_cart_items WHERE session_key = ?
            ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = MIN(?, quantity + excluded.quantity)`)
            .run(userId, sessionKey, MAX_CART_QUANTITY_PER_PRODUCT);
    }

    get hasOwner() {
        return this.#owner != null;
    }

    read() {
        const items = this.hasOwner ? this.#db.prepare(`
            SELECT p.*, c.quantity, p.price * c.quantity AS subtotal
            FROM ${this.#table} c JOIN products p ON p.id = c.product_id
            WHERE c.${this.#ownerColumn} = ? ORDER BY p.id`).all(this.#owner) : [];
        return {
            items,
            total: items.reduce((sum, item) => sum + item.subtotal, 0),
            count: items.reduce((sum, item) => sum + item.quantity, 0)
        };
    }

    quantityOf(productId) {
        if (!this.hasOwner) return 0;
        return this.#db.prepare(`SELECT quantity FROM ${this.#table}
            WHERE ${this.#ownerColumn} = ? AND product_id = ?`).get(this.#owner, productId)?.quantity ?? 0;
    }

    add(productId, quantity) {
        const result = this.#db.prepare(`
            INSERT INTO ${this.#table} (${this.#ownerColumn}, product_id, quantity) VALUES (?, ?, ?)
            ON CONFLICT(${this.#ownerColumn}, product_id) DO UPDATE SET quantity = quantity + excluded.quantity
            WHERE quantity + excluded.quantity <= ?`).run(this.#owner, productId, quantity, MAX_CART_QUANTITY_PER_PRODUCT);
        return result.changes > 0;
    }

    itemWithStock(productId) {
        if (!this.hasOwner) return null;
        return this.#db.prepare(`SELECT c.quantity, p.stock
            FROM ${this.#table} c JOIN products p ON p.id = c.product_id
            WHERE c.${this.#ownerColumn} = ? AND c.product_id = ?`).get(this.#owner, productId);
    }

    setQuantity(productId, quantity) {
        this.#db.prepare(`UPDATE ${this.#table} SET quantity = ?
            WHERE ${this.#ownerColumn} = ? AND product_id = ?`).run(quantity, this.#owner, productId);
    }

    remove(productId) {
        if (!this.hasOwner) return;
        this.#db.prepare(`DELETE FROM ${this.#table}
            WHERE ${this.#ownerColumn} = ? AND product_id = ?`).run(this.#owner, productId);
    }

    clear() {
        this.#db.prepare(`DELETE FROM ${this.#table} WHERE ${this.#ownerColumn} = ?`).run(this.#owner);
    }
}

module.exports = { Cart, MAX_CART_QUANTITY_PER_PRODUCT };
