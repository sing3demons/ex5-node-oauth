import { z } from 'zod';

export type ValidationResult<T> =
    | {
        success: true;
        desc: string;
        data: T;
    }
    | {
        success: false;
        desc: string;
        data: Array<{ field: string; message: string }>;
    };

export function validate<T>(schema: z.ZodSchema<T>, data: unknown): ValidationResult<T> {
    const result = schema.safeParse(data);
    if (result.success) {
        return {
            success: true,
            desc: 'Validation succeeded',
            data: result.data,
        };
    } else {
        return {
            success: false,
            desc: 'Validation failed',
            data: result.error.issues.map((err: z.ZodIssue) => ({
                field: err.path.join('.'),
                message: err.message,
            })),
        };
    }
}
