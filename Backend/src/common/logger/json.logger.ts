import { Injectable, LoggerService } from '@nestjs/common';

@Injectable()
export class JsonConsoleLogger implements LoggerService {
  private writeEntry(
    level: 'info' | 'warn' | 'error' | 'debug' | 'verbose',
    message: unknown,
    context?: string,
    trace?: string,
  ): void {
    const formattedMessage =
      typeof message === 'string'
        ? message
        : message instanceof Error
          ? message.message
          : JSON.stringify(message);

    const payload: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      ...(context ? { context } : {}),
      message: formattedMessage,
      ...(trace ? { trace } : {}),
    };

    const line = `${JSON.stringify(payload)}\n`;
    if (level === 'error') {
      process.stderr.write(line);
    } else {
      process.stdout.write(line);
    }
  }

  log(message: unknown, ...optionalParams: any[]): void {
    const context =
      typeof optionalParams[optionalParams.length - 1] === 'string'
        ? optionalParams[optionalParams.length - 1]
        : undefined;
    this.writeEntry('info', message, context);
  }

  error(message: unknown, ...optionalParams: any[]): void {
    let trace: string | undefined;
    let context: string | undefined;
    if (optionalParams.length >= 2) {
      trace = typeof optionalParams[0] === 'string' ? optionalParams[0] : undefined;
      context =
        typeof optionalParams[optionalParams.length - 1] === 'string'
          ? optionalParams[optionalParams.length - 1]
          : undefined;
    } else if (optionalParams.length === 1 && typeof optionalParams[0] === 'string') {
      context = optionalParams[0];
    }
    this.writeEntry('error', message, context, trace);
  }

  warn(message: unknown, ...optionalParams: any[]): void {
    const context =
      typeof optionalParams[optionalParams.length - 1] === 'string'
        ? optionalParams[optionalParams.length - 1]
        : undefined;
    this.writeEntry('warn', message, context);
  }

  debug(message: unknown, ...optionalParams: any[]): void {
    const context =
      typeof optionalParams[optionalParams.length - 1] === 'string'
        ? optionalParams[optionalParams.length - 1]
        : undefined;
    this.writeEntry('debug', message, context);
  }

  verbose(message: unknown, ...optionalParams: any[]): void {
    const context =
      typeof optionalParams[optionalParams.length - 1] === 'string'
        ? optionalParams[optionalParams.length - 1]
        : undefined;
    this.writeEntry('verbose', message, context);
  }
}
