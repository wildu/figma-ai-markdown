import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';

export function checkBearer(req: FastifyRequest, expected: string): boolean {
  const header = req.headers['authorization'];
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const token = header.slice('Bearer '.length);
  return constantTimeStringEquals(token, expected);
}

export function checkSharedSecret(req: FastifyRequest, expected: string): boolean {
  if (checkBearer(req, expected)) return true;
  const headerValue = req.headers['x-ingest-secret'];
  if (typeof headerValue === 'string') {
    return constantTimeStringEquals(headerValue, expected);
  }
  return false;
}

function constantTimeStringEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
