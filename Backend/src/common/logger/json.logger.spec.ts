import { JsonConsoleLogger } from './json.logger';

describe('JsonConsoleLogger', () => {
  it('writes single-line structured JSON entries to stdout and stderr', () => {
    const outSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const errSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);

    try {
      const logger = new JsonConsoleLogger();
      logger.log('HTTP server ready', 'Bootstrap');
      logger.error('Redis connection dropped', 'ErrorTrace', 'RedisPool');

      expect(outSpy).toHaveBeenCalledTimes(1);
      const parsedOut = JSON.parse(String(outSpy.mock.calls[0][0]).trim());
      expect(parsedOut).toEqual(
        expect.objectContaining({
          level: 'info',
          context: 'Bootstrap',
          message: 'HTTP server ready',
          timestamp: expect.any(String),
        }),
      );

      expect(errSpy).toHaveBeenCalledTimes(1);
      const parsedErr = JSON.parse(String(errSpy.mock.calls[0][0]).trim());
      expect(parsedErr).toEqual(
        expect.objectContaining({
          level: 'error',
          context: 'RedisPool',
          message: 'Redis connection dropped',
          trace: 'ErrorTrace',
          timestamp: expect.any(String),
        }),
      );
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
