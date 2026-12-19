import type { IncomingMessage, ServerResponse } from 'node:http'
export declare function clickhouse(req: IncomingMessage, res: ServerResponse, next: () => void): void
export declare function relay(request: Request): Promise<Response>
export declare function parseRead(
  url: URL,
  headers: Headers,
): number | { path: string; batch: string | null; spans: { start: number; end: number }[] }
