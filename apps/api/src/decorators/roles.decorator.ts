import { SetMetadata } from '@nestjs/common';

/**
 * Decorator to specify which roles are allowed to access an endpoint
 * Usage: @Roles('COMPANY_ADMIN', 'SALES_MANAGER')
 */
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
