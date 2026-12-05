import { readFile } from 'node:fs/promises';
import { createConnection } from 'mysql2/promise';

const config = {
  host: process.env.LAW_DATABASE_HOST,
  port: Number(process.env.LAW_DATABASE_PORT ?? 3306),
  database: process.env.LAW_DATABASE_NAME,
  user: process.env.LAW_DATABASE_USER,
  password: process.env.LAW_DATABASE_PASSWORD,
};
if (Object.values(config).some((value) => !value) || !Number.isInteger(config.port)) {
  throw new Error('Missing isolated Law test database configuration.');
}
const connection = await createConnection({ ...config, multipleStatements: true, connectTimeout: 5000 });
try {
  const sql = await readFile(new URL('../test/fixtures/synthetic-security.sql', import.meta.url), 'utf8');
  await connection.query(sql);
  const [rows] = await connection.query('SELECT COUNT(*) AS count FROM law_work_items');
  process.stdout.write(`Seeded ${rows[0].count} synthetic work items.\n`);
} finally {
  await connection.end();
}
