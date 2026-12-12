import { APP_GUARD } from '@nestjs/core';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { ThrottlerException, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { AuthController } from './modules/auth/auth.controller';

describe('Global Rate Limiting, Swagger & CORS Hardening (Group 3)', () => {
  const originalEnv = process.env;
  let AppModule: typeof import('./app.module').AppModule;
  let THROTTLER_CONFIG: typeof import('./app.module').THROTTLER_CONFIG;
  let buildCorsOriginValidator: typeof import('./main').buildCorsOriginValidator;
  let configureApp: typeof import('./main').configureApp;
  let resolveListenHost: typeof import('./main').resolveListenHost;

  beforeAll(async () => {
    process.env = {
      ...originalEnv,
      MONGODB_URI: originalEnv.MONGODB_URI || 'mongodb://localhost:27017/ielts_lms_test',
      JWT_ACCESS_SECRET:
        originalEnv.JWT_ACCESS_SECRET || 'test-access-secret-minimum-32-chars!!',
      JWT_REFRESH_SECRET:
        originalEnv.JWT_REFRESH_SECRET || 'test-refresh-secret-minimum-32-chars!',
    };

    const [appModule, mainModule] = await Promise.all([
      import('./app.module'),
      import('./main'),
    ]);
    AppModule = appModule.AppModule;
    THROTTLER_CONFIG = appModule.THROTTLER_CONFIG;
    buildCorsOriginValidator = mainModule.buildCorsOriginValidator;
    configureApp = mainModule.configureApp;
    resolveListenHost = mainModule.resolveListenHost;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('AppModule global ThrottlerGuard', () => {
    it('registers { provide: APP_GUARD, useClass: ThrottlerGuard } in AppModule providers', () => {
      const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule) || [];
      expect(providers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            provide: APP_GUARD,
            useClass: ThrottlerGuard,
          }),
        ]),
      );
    });
  });

  describe('AuthController @Throttle decorators & ThrottlerGuard behavior', () => {
    it('decorates login, forgotPassword, and resetPassword with login(10/60000) and refresh with default(30/60000)', () => {
      for (const methodName of ['login', 'forgotPassword', 'resetPassword'] as const) {
        const handler = AuthController.prototype[methodName];
        expect(Reflect.getMetadata('THROTTLER:LIMITlogin', handler)).toBe(10);
        expect(Reflect.getMetadata('THROTTLER:TTLlogin', handler)).toBe(60000);
      }

      const refreshHandler = AuthController.prototype.refresh;
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', refreshHandler)).toBe(30);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', refreshHandler)).toBe(60000);
    });

    it('enforces 10 req/min on login while allowing 30 req/min on refresh without false 10-req cap', async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [ThrottlerModule.forRoot(THROTTLER_CONFIG)],
        providers: [ThrottlerGuard],
      }).compile();
      await moduleRef.init();

      try {
        const guard = moduleRef.get(ThrottlerGuard);

        const makeContext = (handler: (...args: any[]) => unknown, ip: string) =>
          ({
            getHandler: () => handler,
            getClass: () => AuthController,
            switchToHttp: () => ({
              getRequest: () => ({ ip, headers: {} }),
              getResponse: () => ({ header: jest.fn(), setHeader: jest.fn() }),
            }),
          }) as any;

        const loginCtx = makeContext(AuthController.prototype.login, '203.0.113.10');
        for (let i = 0; i < 10; i++) {
          await expect(guard.canActivate(loginCtx)).resolves.toBe(true);
        }
        await expect(guard.canActivate(loginCtx)).rejects.toThrow(ThrottlerException);

        const refreshCtx = makeContext(AuthController.prototype.refresh, '203.0.113.11');
        for (let i = 0; i < 30; i++) {
          await expect(guard.canActivate(refreshCtx)).resolves.toBe(true);
        }
        await expect(guard.canActivate(refreshCtx)).rejects.toThrow(ThrottlerException);
      } finally {
        await moduleRef.close();
      }
    });
  });

  describe('CORS origin validator', () => {
    it('allows localhost/127.0.0.1 in development and denies unknown origins with callback(null, false) (no Error)', () => {
      const validator = buildCorsOriginValidator(['https://app.example.com'], 'development');

      const invoke = (origin?: string) => {
        const cb = jest.fn();
        validator(origin, cb);
        return cb;
      };

      expect(invoke(undefined)).toHaveBeenCalledWith(null, true);
      expect(invoke('http://localhost:5173')).toHaveBeenCalledWith(null, true);
      expect(invoke('http://127.0.0.1:4000')).toHaveBeenCalledWith(null, true);
      expect(invoke('https://app.example.com')).toHaveBeenCalledWith(null, true);

      const denied = invoke('https://evil.example.org');
      expect(denied).toHaveBeenCalledWith(null, false);
    });

    it('rejects arbitrary localhost/127.0.0.1 in production with callback(null, false) and only allows configuredOrigins', () => {
      const validator = buildCorsOriginValidator(['https://lms.prod.example.com'], 'production');

      const invoke = (origin?: string) => {
        const cb = jest.fn();
        validator(origin, cb);
        return cb;
      };

      expect(invoke(undefined)).toHaveBeenCalledWith(null, true);
      expect(invoke('https://lms.prod.example.com')).toHaveBeenCalledWith(null, true);
      expect(invoke('http://localhost:3000')).toHaveBeenCalledWith(null, false);
      expect(invoke('http://127.0.0.1:3000')).toHaveBeenCalledWith(null, false);
      expect(invoke('https://attacker.example.com')).toHaveBeenCalledWith(null, false);
    });
  });

  describe('configureApp HTTP bootstrap hardening', () => {
    const createMockApp = (nodeEnv: string) => {
      const expressInstance = { set: jest.fn() };
      const middlewares: Array<(...args: any[]) => unknown> = [];
      const configService = {
        get: jest.fn((key: string, defaultValue?: unknown) => {
          const map: Record<string, unknown> = {
            nodeEnv,
            apiPrefix: 'api/v1',
            port: 3000,
            'cors.allowedOrigins': ['https://lms.prod.example.com'],
          };
          return map[key] !== undefined ? map[key] : defaultValue;
        }),
      } as unknown as ConfigService;

      const app: any = {
        get: jest.fn().mockReturnValue(configService),
        getHttpAdapter: jest.fn().mockReturnValue({
          getInstance: () => expressInstance,
        }),
        use: jest.fn((mw: (...args: any[]) => unknown) => middlewares.push(mw)),
        enableCors: jest.fn(),
        setGlobalPrefix: jest.fn(),
        useGlobalPipes: jest.fn(),
        useGlobalFilters: jest.fn(),
        useGlobalInterceptors: jest.fn(),
      };

      return { app, expressInstance, middlewares, configService };
    };

    it('sets trust proxy = 2 in production (Cloudflare + Edge proxy hops), registers 2mb parsers, and disables Swagger', () => {
      const createDocSpy = jest
        .spyOn(SwaggerModule, 'createDocument')
        .mockReturnValue({} as any);
      const setupSpy = jest.spyOn(SwaggerModule, 'setup').mockImplementation(() => undefined);

      const { app, expressInstance, middlewares } = createMockApp('production');
      configureApp(app);

      expect(expressInstance.set).toHaveBeenCalledWith('trust proxy', 2);
      const middlewareNames = middlewares.map((fn) => fn.name);
      expect(middlewareNames).toEqual(expect.arrayContaining(['jsonParser', 'urlencodedParser']));
      expect(createDocSpy).not.toHaveBeenCalled();
      expect(setupSpy).not.toHaveBeenCalled();

      // Dual-stack IPv6 + IPv4 listen host resolution for Railway *.railway.internal
      expect(resolveListenHost(undefined)).toBeUndefined();
      expect(resolveListenHost('  ')).toBeUndefined();
      expect(resolveListenHost('127.0.0.1')).toBe('127.0.0.1');
    });

    it('enables Swagger docs when nodeEnv is not production', () => {
      const createDocSpy = jest
        .spyOn(SwaggerModule, 'createDocument')
        .mockReturnValue({ openapi: '3.0.0' } as any);
      const setupSpy = jest.spyOn(SwaggerModule, 'setup').mockImplementation(() => undefined);

      const { app } = createMockApp('development');
      configureApp(app);

      expect(createDocSpy).toHaveBeenCalledTimes(1);
      expect(setupSpy).toHaveBeenCalledWith(
        'api/v1/docs',
        app,
        { openapi: '3.0.0' },
        expect.any(Object),
      );
    });
  });

  describe('GlobalExceptionFilter Mongoose validation formatting', () => {
    it('maps Mongoose ValidationError to 400 Bad Request with user-friendly Vietnamese errors instead of raw path strings', () => {
      const filter = new GlobalExceptionFilter();
      const statusFn = jest.fn();
      const jsonFn = jest.fn();
      statusFn.mockReturnValue({ json: jsonFn });

      const host: any = {
        switchToHttp: () => ({
          getResponse: () => ({ status: statusFn }),
          getRequest: () => ({
            method: 'PUT',
            url: '/api/v1/teacher/exam-tests/123/structure',
            headers: {},
            correlationId: 'corr-1',
          }),
        }),
      };

      const mongooseErr: any = new Error(
        'ExamTest validation failed: parts.0.questionGroups.0.questions.5.prompt: Path `prompt` is required.',
      );
      mongooseErr.name = 'ValidationError';
      mongooseErr.errors = {
        'parts.0.questionGroups.0.questions.5.prompt': {
          path: 'prompt',
          kind: 'required',
          message: 'Path `prompt` is required.',
        },
      };

      filter.catch(mongooseErr, host);

      expect(statusFn).toHaveBeenCalledWith(400);
      expect(jsonFn).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Phần 1 · Nhóm 1 · Câu thứ 6: Vui lòng nhập nội dung câu hỏi.',
          errors: ['Phần 1 · Nhóm 1 · Câu thứ 6: Vui lòng nhập nội dung câu hỏi.'],
        }),
      );
    });
  });
});
