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
| `order-status.js` | Допустимые переходы между статусами заказа |
| `tests/api.test.js` | Интеграционный тест API |

## Диаграммы классов

GameBox написан преимущественно на функциях. На диаграммах `«module»` обозначает файл с функциями, а `«record»` — структуру данных. `HttpError` — класс JavaScript. В обеих версиях показаны основные связи между интерфейсом, API, каталогом и заказами.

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

Итоговая версия `f8236f0`. Маршрутизация делегирует работу отдельным обработчикам. Клиент вынес административные части карточки и настройку фильтров в именованные функции. Управление транзакциями собрано в `database.js`, а правила статусов — в `order-status.js`.

```mermaid
classDiagram
    direction TB

    class Client["public/app.js"] {
        <<module>>
        state
        render()
        filterCatalog()
        orderCard(order, admin)
        renderOrderCustomer(order)
        renderOrderStatusForm(order)
        bindAdminOrderFilters(orders, list)
    }
    class Server["server.js"] {
        <<module>>
        api(req, res, url)
        checkoutOrder(req, res)
        handleCartRequest(req, res, method, match)
        handleAdminRequest(req, res, method, route)
        listCustomerOrders(userId)
        listAdminOrders()
    }
    class Database["database.js"] {
        <<module>>
        demoProducts
        legacyProductImages
        openDatabase(filename)
        localizeCatalogImages(db)
        withTransaction(db, begin, run)
    }
    class StatusModule["order-status.js"] {
        <<module>>
        statuses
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
    Client ..> Product : показывает в каталоге
    Client ..> Order : показывает карточку
    Server ..> Database : открывает базу и выполняет транзакции
    Server ..> HttpError : формирует ошибки API
    Error <|-- HttpError
    Database ..> Product : загружает начальный каталог
    Server ..> Order : строит выборку для каждой роли
    Server ..> StatusModule : ищет статус по коду
    StatusModule "1" --> "4" OrderStatus : хранит правила
    Order --> "1" OrderStatus : использует строковый код
    Order "1" *-- "0..*" OrderItem : содержит
```

Четыре статуса заказа — `new`, `processing`, `completed` и `cancelled`. При отмене заказа сервер использует свойство `restocksReservedItems`, чтобы определить, нужно ли возвращать зарезервированный товар. [Исходники версии «Стало»](https://github.com/stepanpetukhov06-cell/gamebox-refactoring/tree/f8236f0a5f0e3d7effaf046d797d77b301f7541b)

[Структура карточки заказа до и после рефакторинга](docs/order-card.md)

## Тестирование

```bash
npm test
```

Тест проверяет работу каталога, регистрации, корзины, заказов, отзывов и прав администратора на временной базе SQLite.

## Рефакторинг

Разбор недостатков, сравнение кода и ссылки на коммиты будут собраны в разделе [Issues](https://github.com/stepanpetukhov06-cell/gamebox-refactoring/issues).
