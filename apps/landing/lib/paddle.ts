import { initializePaddle, type Environments, type Paddle, type PaddleEventData } from '@paddle/paddle-js';

/** True when the build has a Paddle client token, so Paddle.js can load. */
export function paddleConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN);
}

/**
 * Loads Paddle.js with the public token. Paddle keeps one instance per page, and a
 * second call updates it (for example, to attach the checkout's event callback).
 */
export function loadPaddle(eventCallback?: (event: PaddleEventData) => void): Promise<Paddle | undefined> {
  const environment = (process.env.NEXT_PUBLIC_PADDLE_ENVIRONMENT ?? 'production') as Environments;
  return initializePaddle({
    environment,
    token: process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN!,
    ...(eventCallback ? { eventCallback } : {}),
  });
}

/**
 * Formats a money amount in the currency's major unit (9.99 is $9.99), the unit
 * Paddle.js checkout events use.
 */
export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
