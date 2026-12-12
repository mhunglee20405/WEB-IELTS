import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface MongooseValidationFieldError {
  path?: string;
  kind?: string;
  message?: string;
}

function formatMongooseValidationErrors(
  errorsMap: Record<string, MongooseValidationFieldError>,
): string[] {
  const friendly: string[] = [];
  for (const [fullPath, entry] of Object.entries(errorsMap)) {
    const detailedMatch =
      /parts\.(\d+)\.questionGroups\.(\d+)\.questions\.(\d+)\.([^.]+)$/.exec(fullPath);
    const questionMatch = /questions\.(\d+)\.([^.]+)$/.exec(fullPath);
    const qLabel = detailedMatch
      ? `Phần ${Number(detailedMatch[1]) + 1} · Nhóm ${Number(detailedMatch[2]) + 1} · Câu thứ ${Number(detailedMatch[3]) + 1}`
      : questionMatch
        ? `Câu thứ ${Number(questionMatch[1]) + 1}`
        : null;
    const fieldName = detailedMatch
      ? detailedMatch[4]
      : questionMatch
        ? questionMatch[2]
        : (entry?.path ?? fullPath);
    const isRequired = entry?.kind === 'required';

    if (fieldName === 'prompt' && isRequired) {
      friendly.push(
        qLabel
          ? `${qLabel}: Vui lòng nhập nội dung câu hỏi.`
          : 'Nội dung câu hỏi không được để trống.',
      );
    } else if (fieldName === 'title' && isRequired) {
      friendly.push('Tiêu đề không được để trống.');
    } else if (isRequired) {
      friendly.push(
        qLabel
          ? `${qLabel}: Vui lòng điền đầy đủ thông tin bắt buộc.`
          : 'Vui lòng điền đầy đủ các thông tin bắt buộc.',
      );
    } else {
      friendly.push(
        qLabel
          ? `${qLabel}: Dữ liệu chưa hợp lệ, vui lòng kiểm tra lại.`
          : 'Dữ liệu gửi lên chưa hợp lệ, vui lòng kiểm tra lại.',
      );
    }
  }
  return Array.from(new Set(friendly));
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { correlationId?: string }>();

    const correlationId =
      request.correlationId ||
      (request.headers['x-correlation-id'] as string) ||
      (request.headers['x-request-id'] as string);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'InternalServerError';
    let extraCode: string | undefined;
    let extraErrors: string[] | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resp = exceptionResponse as Record<string, unknown>;
        message = (resp['message'] as string | string[]) || exception.message;
        error = (resp['error'] as string) || exception.name;
      } else {
        message = exception.message;
        error = exception.name;
      }
    } else if (
      exception instanceof Error &&
      exception.name === 'ValidationError' &&
      'errors' in exception &&
      typeof (exception as { errors?: unknown }).errors === 'object' &&
      (exception as { errors?: unknown }).errors !== null
    ) {
      this.logger.error(
        `[Correlation: ${correlationId || 'none'}] Mongoose validation error at ${request.method} ${request.url}: ${exception.message}`,
        exception.stack,
      );
      const formatted = formatMongooseValidationErrors(
        (exception as unknown as { errors: Record<string, MongooseValidationFieldError> }).errors,
      );
      status = HttpStatus.BAD_REQUEST;
      error = 'Bad Request';
      extraCode = 'VALIDATION_ERROR';
      extraErrors = formatted;
      message =
        formatted.length > 0
          ? formatted.join('; ')
          : 'Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.';
    } else if (exception instanceof Error && exception.name === 'CastError') {
      this.logger.error(
        `[Correlation: ${correlationId || 'none'}] Mongoose cast error at ${request.method} ${request.url}: ${exception.message}`,
        exception.stack,
      );
      status = HttpStatus.BAD_REQUEST;
      error = 'Bad Request';
      extraCode = 'VALIDATION_ERROR';
      message = 'Định dạng dữ liệu hoặc mã định danh không hợp lệ.';
    } else if (exception instanceof Error) {
      this.logger.error(
        `[Correlation: ${correlationId || 'none'}] Unhandled error at ${request.method} ${request.url}: ${exception.message}`,
        exception.stack,
      );
      // In production, do not leak internal database errors or unhandled system errors
      if (process.env.NODE_ENV === 'production') {
        message = 'Internal server error';
        error = 'InternalServerError';
      } else {
        message = exception.message;
        error = exception.name;
      }
    }

    const out: Record<string, any> = {
      statusCode: status,
      error,
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
      ...(correlationId ? { correlationId } : {}),
      ...(extraCode ? { code: extraCode } : {}),
      ...(extraErrors ? { errors: extraErrors } : {}),
    };

    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resp = exceptionResponse as Record<string, unknown>;
        if (resp['code']) out.code = resp['code'];
        if (resp['errors']) out.errors = resp['errors'];
        if (resp['details']) out.details = resp['details'];
        if (resp['info']) out.info = resp['info'];
      }
    }

    response.status(status).json(out);
  }
}
