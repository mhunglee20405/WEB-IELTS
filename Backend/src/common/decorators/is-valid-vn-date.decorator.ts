import { registerDecorator, ValidationOptions } from 'class-validator';
import { isValidCalendarDateVn } from 'src/common/utils/timezone.util';

export function IsValidVnDate(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidVnDate',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be a valid calendar date in YYYY-MM-DD format`,
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return isValidCalendarDateVn(value);
        },
      },
    });
  };
}
