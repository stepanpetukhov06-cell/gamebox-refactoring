# GameBox

Лабораторная работа по дисциплине «Рефакторинг».

Game Box — учебный интернет-магазин настольных игр. Покупатель может подобрать игру в каталоге, добавить её в корзину и оформить заказ. Администратор управляет ассортиментом, остатками и статусами заказов.

Исходный проект доступен в [репозитории GameBox](https://github.com/stepanpetukhov06-cell/GameBox).

## Возможности

- Каталог с поиском, фильтрацией по категориям и сортировкой по цене и рейтингу.
- Карточки игр с описанием, количеством игроков, длительностью партии, возрастными ограничениями и отзывами.
- Корзина для гостей и зарегистрированных пользователей, оформление заказов и история заказов в личном кабинете.
- Регистрация и вход в аккаунт. Покупатели могут оценить игру и оставить отзыв после выполнения заказа.
- Панель администратора для редактирования каталога, учёта остатков и обработки заказов.

## Запуск

Потребуется Node.js 22.13 или новее. Устанавливать зависимости не нужно.

```bash
git clone https://github.com/stepanpetukhov06-cell/gamebox-refactoring.git
cd gamebox-refactoring
npm start
```

Откройте [http://localhost:3000](http://localhost:3000). В Windows сервер также можно запустить через `start.bat`.

При первом запуске приложение создаёт базу `data/gamebox.sqlite` и заполняет каталог демо-играми. Чтобы задать свои данные для входа в панель администратора, установите переменные окружения `ADMIN_EMAIL` и `ADMIN_PASSWORD` перед первым запуском.

## Технологии и структура

Клиентская часть написана на HTML, CSS и JavaScript, сервер использует Node.js, данные хранятся в SQLite.

| Путь | Назначение |
| --- | --- |
| `public/` | Интерфейс магазина и изображения игр |
| `server.js` | HTTP-сервер и API |
| `database.js` и `schema.sql` | Инициализация базы, схема и начальные данные |
| `catalog-bootstrap.js` | Начальное заполнение каталога и перенос старых изображений |
| `cart-store.js` | Хранение гостевых корзин и корзин аккаунтов |
| `order-status.js` | Допустимые переходы между статусами заказа |
| `public/product-field-rules.js` | Общие ограничения полей товара для браузера и сервера |
| `tests/api.test.js` | Интеграционный тест API |

## Диаграммы классов

GameBox написан преимущественно на функциях. На диаграммах `«module»` обозначает JavaScript-модуль, а `«record»` — структуру данных. `HttpError` и `Cart` — классы JavaScript.

### Было

Исходная версия `4bdc1a4`. Серверная функция `api` выбирала маршрут и выполняла операции с корзиной, заказами и каталогом. В браузере `orderCard` сама формировала всю разметку заказа, включая административные блоки.

```mermaid
classDiagram
    direction TB

    class Client["public/app.js"] {
        <<module>>
        state
        render()
        filterCatalog()
        ordersPage(current, admin)
        orderCard(order, admin)
    }
    class Server["server.js"] {
        <<module>>
        orderTransitions
        api(req, res, url)
        staticFile(req, res, url)
        getCart(owner, target)
        listOrders(userId)
    }
    class Database["database.js"] {
        <<module>>
        demoProducts
        legacyProductImages
        openDatabase(filename)
        localizeCatalogImages(db)
    }
    class HttpError {
        +status
        +message
    }
    class Error {
        <<JavaScript>>
    }
    class Product["Игра"] {
        <<record>>
        id
        name
        category
        price
        stock
    }
    class Order["Заказ"] {
        <<record>>
        id
        user_id
        status
        total
        items
    }
    class OrderItem["Позиция заказа"] {
        <<record>>
        name
        quantity
        price
    }
    Client ..> Server : вызывает API по HTTP
    Client ..> Product : показывает в каталоге
    Client ..> Order : показывает карточку
    Server ..> Database : открывает базу
    Server ..> HttpError : формирует ошибки API
    Error <|-- HttpError
    Database ..> Product : загружает начальный каталог
    Server ..> Order : собирает из строк SQLite
    Order "1" *-- "0..*" OrderItem : содержит
```

[Исходники версии «Было»](https://github.com/stepanpetukhov06-cell/gamebox-refactoring/tree/4bdc1a4117f92f3dca412a42f568b7131d88d906)

### Стало

Диаграмма соответствует версии `f1a5224`.

```mermaid
classDiagram
    direction TB

    class Client["public/app.js"] {
        <<module>>
        render()
        adminForm(product)
        orderCard(order, admin)
        renderProductCard(product)
        catalog(current, filters)
        selectCatalogProducts(products, filters)
    }
    class Server["server.js"] {
        <<module>>
        api(req, res, url)
        checkoutOrder(req, res)
        handleCartRequest(req, res, method, match)
        handleAdminRequest(req, res, method, route)
        productData(data)
    }
    class Database["database.js"] {
        <<module>>
        openDatabase(filename)
        withTransaction(db, begin, run)
    }
    class Catalog["catalog-bootstrap.js"] {
        <<module>>
        demoProducts
        seedDemoCatalog(db)
        localizeCatalogImages(db, withTransaction)
    }
    class FieldRules["product-field-rules.js"] {
        <<module>>
        PRODUCT_FIELD_RULES
    }
    class Cart {
        +forAccount(db, userId)
        +forGuest(db, sessionKey)
        +read()
        +add(productId, quantity)
        +setQuantity(productId, quantity)
        +remove(productId)
        +clear()
    }
    class StatusModule["order-status.js"] {
        <<module>>
        findOrderStatus(id)
    }
    class OrderStatus["Статус заказа"] {
        <<record>>
        id
        allowedNext
        restocksReservedItems
    }
    class HttpError {
        +status
        +message
    }
    class Error {
        <<JavaScript>>
    }
    class Product["Игра"] {
        <<record>>
        id
        name
        category
        price
        stock
    }
    class Order["Заказ"] {
        <<record>>
        id
        user_id
        status
        total
        items
    }
    class OrderItem["Позиция заказа"] {
        <<record>>
        name
        quantity
        price
    }

    Client ..> Server : вызывает API по HTTP
    Client ..> FieldRules : настраивает форму
    Server ..> FieldRules : проверяет запрос
    Server ..> Database : открывает базу
    Database ..> Catalog : заполняет и обновляет каталог
    Catalog ..> Product : сохраняет игры
    Server ..> Cart : читает и меняет корзину
    Cart ..> Product : читает данные игр
    Server ..> HttpError : формирует ошибки API
    Error <|-- HttpError
    Server ..> StatusModule : ищет статус
    StatusModule --> OrderStatus : хранит правила переходов
    Server ..> Order : собирает и оформляет заказы
    Order --> "1" OrderStatus : хранит код статуса
    Order "1" *-- "0..*" OrderItem : содержит
```

[Исходники версии «Стало»](https://github.com/stepanpetukhov06-cell/gamebox-refactoring/tree/f1a5224823550be6912022bcc7d5a56c5f3f1551)

| Участок | Было | Стало |
| --- | --- | --- |
| Корзина | Обработчики HTTP напрямую обращались к таблицам корзины | Класс `Cart` скрывает таблицы и ключ владельца |
| Начальный каталог | Заполнение и перенос старых изображений находились в модуле запуска базы | `database.js` вызывает специализированный `catalog-bootstrap.js` |
| Ограничения товара | Форма и сервер задавали допустимые значения отдельно | Оба используют `product-field-rules.js` |
| Фильтр каталога | Настройки читались из общего состояния приложения | Категория, запрос и сортировка передаются функции отбора одним объектом |
| Статусы заказа | Переходы и возврат остатков описывались в разных проверках | Объекты статусов связывают код с переходами и правилом возврата |

[Структура карточки заказа до и после рефакторинга](docs/order-card.md)

## Тестирование

```bash
npm test
```

Тест проверяет работу каталога, регистрации, корзины, заказов, отзывов и прав администратора на временной базе SQLite.

## Рефакторинг

Разбор недостатков, сравнение кода и ссылки на коммиты будут собраны в разделе [Issues](https://github.com/stepanpetukhov06-cell/gamebox-refactoring/issues).
