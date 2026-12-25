const completed = { id: 'completed', allowedNext: [] };
const cancelled = { id: 'cancelled', allowedNext: [], restocksReservedItems: true };
const processing = { id: 'processing', allowedNext: [completed.id, cancelled.id] };
const accepted = { id: 'new', allowedNext: [processing.id, cancelled.id] };
const statuses = new Map([accepted, processing, completed, cancelled].map(status => [status.id, status]));

function findOrderStatus(id) {
    return statuses.get(id);
}

module.exports = { completed, findOrderStatus };
