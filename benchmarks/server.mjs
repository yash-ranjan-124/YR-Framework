import { createApp } from '../dist/index.js';
const kind = process.argv[2];
const payload = () => ({ hello: 'world' });
let port;
if (kind === 'yr') {
  const app = await createApp({
    config: { logLevel: 'silent' },
    graph: { hello: [] },
    modules: {
      hello: () => ({
        service: payload,
        controllers: [{ routes: () => [{ method: 'GET', path: '/hello', handle: payload }] }],
      }),
    },
  });
  port = await app.listen(0);
} else if (kind === 'fastify') {
  const app = (await import('fastify')).default({ logger: false });
  app.get('/hello', async () => payload());
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = app.server.address().port;
} else if (kind === 'hono') {
  const { Hono } = await import('hono');
  const { serve } = await import('@hono/node-server');
  const app = new Hono();
  app.get('/hello', (c) => c.json(payload()));
  port = await new Promise((resolve) =>
    serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) => resolve(info.port)),
  );
} else if (kind === 'nest') {
  await import('reflect-metadata');
  const { NestFactory } = await import('@nestjs/core');
  const { Controller, Get, Module } = await import('@nestjs/common');
  class Hello {
    hello() {
      return payload();
    }
  }
  Controller()(Hello);
  Get('hello')(Hello.prototype, 'hello', Object.getOwnPropertyDescriptor(Hello.prototype, 'hello'));
  class Root {}
  Module({ controllers: [Hello] })(Root);
  const app = await NestFactory.create(Root, { logger: false });
  await app.listen(0, '127.0.0.1');
  port = app.getHttpServer().address().port;
} else {
  const app =
    kind === 'express' ? (await import('express')).default() : new (await import('koa')).default();
  if (kind === 'express') app.get('/hello', (_req, res) => res.json(payload()));
  else
    app.use((ctx) => {
      if (ctx.method === 'GET' && ctx.path === '/hello') ctx.body = payload();
    });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  port = server.address().port;
}
process.send(port);
