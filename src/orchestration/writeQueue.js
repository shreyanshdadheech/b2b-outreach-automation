/**
 * Write Queue Utility
 * Handles concurrent write operations safely for SQLite
 * Critical for parallel scrapers
 */

const { getDB } = require('../db/sqlite');

/**
 * Write Queue Class
 * Ensures sequential database writes from parallel workers
 */
class WriteQueue {
  constructor() {
    this.db = getDB();
    this.queue = [];
    this.processing = false;
    this.batchSize = 50; // Process up to 50 operations at once
    this.flushInterval = 100; // Flush every 100ms max
    this.pendingBatch = [];
    this.flushTimer = null;
  }

  /**
   * Add operation to queue
   */
  async add(operation) {
    return new Promise((resolve, reject) => {
      this.queue.push({
        operation,
        resolve,
        reject,
        timestamp: Date.now()
      });

      this.process();

      // Set flush timer if not already set
      if (!this.flushTimer) {
        this.flushTimer = setTimeout(() => this.flush(), this.flushInterval);
      }
    });
  }

  /**
   * Add multiple operations to queue
   */
  async addAll(operations) {
    return Promise.all(operations.map(op => this.add(op)));
  }

  /**
   * Process queue
   */
  async process() {
    if (this.processing || this.queue.length === 0) {
      return;
    }

    this.processing = true;

    try {
      while (this.queue.length > 0) {
        const item = this.queue.shift();

        try {
          const result = item.operation();
          item.resolve(result);
        } catch (error) {
          item.reject(error);
        }
      }
    } finally {
      this.processing = false;

      // If more items were added while processing
      if (this.queue.length > 0) {
        setImmediate(() => this.process());
      }
    }
  }

  /**
   * Flush queue immediately
   */
  async flush() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (!this.processing && this.queue.length > 0) {
      await this.process();
    }
  }

  /**
   * Get queue stats
   */
  getStats() {
    return {
      queueLength: this.queue.length,
      processing: this.processing
    };
  }

  /**
   * Clear queue
   */
  clear() {
    this.queue = [];
  }
}

/**
 * Batched Write Queue for high-volume operations
 */
class BatchedWriteQueue {
  constructor() {
    this.db = getDB();
    this.queue = [];
    this.batchSize = 100;
    this.flushInterval = 1000; // Flush every 1 second
    this.flushTimer = null;
  }

  /**
   * Add operation to queue
   */
  add(operation) {
    return new Promise((resolve, reject) => {
      this.queue.push({
        operation,
        resolve,
        reject
      });

      if (this.queue.length >= this.batchSize) {
        this.flush();
      } else if (!this.flushTimer) {
        this.flushTimer = setTimeout(() => this.flush(), this.flushInterval);
      }
    });
  }

  /**
   * Flush all pending operations
   */
  async flush() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.queue.length === 0) {
      return;
    }

    const operations = this.queue.splice(0, this.queue.length);

    // Process all operations in a transaction
    try {
      const transaction = this.db.raw.transaction(() => {
        const results = [];
        for (const item of operations) {
          try {
            const result = item.operation();
            results.push({ success: true, result });
          } catch (error) {
            results.push({ success: false, error: error.message });
          }
        }
        return results;
      });

      const results = transaction();

      // Resolve/reject original promises
      operations.forEach((item, index) => {
        if (results[index].success) {
          item.resolve(results[index].result);
        } else {
          item.reject(new Error(results[index].error));
        }
      });
    } catch (error) {
      // Reject all if transaction fails
      operations.forEach(item => {
        item.reject(error);
      });
    }
  }

  /**
   * Get queue stats
   */
  getStats() {
    return {
      queueLength: this.queue.length,
      batchSize: this.batchSize
    };
  }
}

// Singleton instances
let writeQueueInstance = null;
let batchedQueueInstance = null;

/**
 * Get write queue instance
 */
function getWriteQueue() {
  if (!writeQueueInstance) {
    writeQueueInstance = new WriteQueue();
  }
  return writeQueueInstance;
}

/**
 * Get batched write queue instance
 */
function getBatchedQueue() {
  if (!batchedQueueInstance) {
    batchedQueueInstance = new BatchedWriteQueue();
  }
  return batchedQueueInstance;
}

module.exports = {
  WriteQueue,
  BatchedWriteQueue,
  getWriteQueue,
  getBatchedQueue
};
