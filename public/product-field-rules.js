const PRODUCT_FIELD_RULES = Object.freeze({
    name: Object.freeze({ minLength: 2, maxLength: 100 }),
    category: Object.freeze({ minLength: 2, maxLength: 60 }),
    short_description: Object.freeze({ minLength: 5, maxLength: 250 }),
    description: Object.freeze({ minLength: 10, maxLength: 3000 }),
    price: Object.freeze({ min: 1, max: 1000000 }),
    players: Object.freeze({ minLength: 1, maxLength: 30 }),
    duration: Object.freeze({ minLength: 1, maxLength: 40 }),
    age: Object.freeze({ minLength: 1, maxLength: 15 }),
    image: Object.freeze({ minLength: 0, maxLength: 1000 }),
    stock: Object.freeze({ min: 0, max: 1000000 })
});

if (typeof module !== 'undefined') {
    module.exports = PRODUCT_FIELD_RULES;
}
