# Карточка заказа

Клиентский код в `public/app.js` написан на функциях. Диаграммы классов Mermaid здесь описывают структуру модуля и объектов, которые он получает от API. Стереотипы обозначают модуль и данные JavaScript.

## До рефакторинга

`ordersPage` передаёт заказ и признак администратора в `orderCard`. Эта функция собирает всю разметку, включая данные покупателя и форму выбора статуса.

```mermaid
classDiagram
    class Client {
        <<module>>
        ordersPage(current, admin)
        orderCard(order, admin) string
    }
    class Order {
        <<data>>
        id
        status
        customer_name
        customer_email
        account_email
        allowed_statuses
        items
    }
    class OrderItem {
        <<data>>
        name
        quantity
        price
    }
    Client ..> Order : отображает
    Order --> "0..*" OrderItem : items
```

## После рефакторинга

`orderCard` по-прежнему собирает карточку. Для режима администратора она вызывает две отдельные функции. `renderOrderCustomer` формирует данные покупателя, а `renderOrderStatusForm` возвращает форму только при наличии допустимых статусов.

```mermaid
classDiagram
    class Client {
        <<module>>
        ordersPage(current, admin)
        orderCard(order, admin) string
        renderOrderCustomer(order) string
        renderOrderStatusForm(order) string
    }
    class Order {
        <<data>>
        id
        status
        customer_name
        customer_email
        account_email
        allowed_statuses
        items
    }
    class OrderItem {
        <<data>>
        name
        quantity
        price
    }
    Client ..> Order : отображает
    Order --> "0..*" OrderItem : items
```
