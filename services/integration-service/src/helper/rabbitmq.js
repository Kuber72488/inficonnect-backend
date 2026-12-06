import amqp from 'amqplib';

let channel;
let connection;

export const QUEUES = {
  PRODUCT: 'product-syncing',
  CUSTOMER: 'customer-syncing',
  ORDER: 'order-syncing',
};

const MAX_RETRIES = 3;

export const connectQueue = async () => {
  try {
    connection = await amqp.connect(
      process.env.RABBITMQ_URL || 'amqp://localhost',
    );

    connection.on('close', () => {
      console.error('RabbitMQ connection closed');
    });

    connection.on('error', (err) => {
      console.error('RabbitMQ connection error:', err.message);
    });

    channel = await connection.createConfirmChannel();

    // Assert main queues & corresponding DLQs for all sync entities
    const queueList = Object.values(QUEUES);
    for (const qName of queueList) {
      const dlqName = `${qName}-dlq`;

      // Assert DLQ
      await channel.assertQueue(dlqName, { durable: true });

      // Assert Main Queue with Dead Letter routing
      await channel.assertQueue(qName, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': dlqName,
        },
      });
    }

    console.log('🐰 RabbitMQ connected & asserted queues:', queueList.join(', '));

    process.on('SIGINT', async () => {
      try {
        await channel.close();
        await connection.close();
        console.log('RabbitMQ closed');
      } catch (err) {
        console.error('Error during shutdown:', err.message);
      }
      process.exit(0);
    });
  } catch (err) {
    console.error('RabbitMQ Connection Error:', err.message);
    console.warn('⚠️  RabbitMQ unavailable — service will start without queue support');
  }
};

export const sendToQueue = async (queueName, data) => {
  if (!channel) {
    console.warn(`⚠️  RabbitMQ not connected — cannot send to queue: ${queueName}`);
    return;
  }

  const ok = channel.sendToQueue(queueName, Buffer.from(JSON.stringify(data)), {
    persistent: true,
    headers: { retries: 0 },
  });

  if (!ok) {
    await new Promise((resolve) => channel.once('drain', resolve));
  }
};

export const consumeQueue = async (queueName, callback) => {
  if (!channel) {
    console.warn(`⚠️  RabbitMQ not connected — skipping consumer for queue: ${queueName}`);
    return;
  }

  channel.prefetch(10);
  const dlqName = `${queueName}-dlq`;

  channel.consume(
    queueName,
    async (msg) => {
      if (!msg || !msg.content) return;

      let data;
      try {
        data = JSON.parse(msg.content.toString());
      } catch (err) {
        console.error('Invalid JSON message');
        channel.ack(msg);
        return;
      }

      const retries = msg.properties.headers?.retries || 0;
      const itemId = data.product_id || data.shopify_customer_id || data.shopify_order_id || data.id || 'item';

      try {
        await callback(data);

        channel.ack(msg);
        console.log(`[${queueName}] Processed successfully: ${itemId}`);
      } catch (err) {
        console.error(`[${queueName}] Processing Error for ${itemId}:`, err.message);

        if (retries < MAX_RETRIES) {
          channel.sendToQueue(queueName, Buffer.from(JSON.stringify(data)), {
            persistent: true,
            headers: { retries: retries + 1 },
          });

          console.log(`[${queueName}] Retry ${retries + 1} for ${itemId}`);
        } else {
          channel.sendToQueue(dlqName, Buffer.from(JSON.stringify(data)), {
            persistent: true,
          });

          console.log(`[${queueName}] Moved to DLQ (${dlqName}): ${itemId}`);
        }

        channel.ack(msg);
      }
    },
    { noAck: false },
  );
};
