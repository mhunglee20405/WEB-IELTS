// Supply baseline unit-test environment defaults when local Backend/.env is absent (e.g. CI).
// NestJS ConfigModule.forRoot({ validationSchema }) validates process.env synchronously
// at @Module() decorator evaluation time when AppModule or WorkerModule is imported.
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ielts_lms_unit_test?replicaSet=rs0';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'unit-test-jwt-access-secret-minimum-32-chars!!';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || 'unit-test-jwt-refresh-secret-minimum-32-chars!';
process.env.MSGPACKR_NATIVE_ACCELERATION_DISABLED = 'true';
