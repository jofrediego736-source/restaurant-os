import { ForbiddenException, NotFoundException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { PrismaService } from '../prisma/prisma.service.js';
import { OrganizationGuard } from './organization.guard.js';
import type { TenantRequest } from './tenant.js';

const ORG_ID = '0190a0c2-0000-7000-8000-000000000001';
const USER = { id: '0190a0c2-0000-7000-8000-0000000000aa', email: 'a@b.co', name: 'Ana' };

function membership(
  overrides: {
    status?: 'ACTIVE' | 'SUSPENDED';
    membershipStatus?: 'ACTIVE' | 'SUSPENDED';
    isSystem?: boolean;
    permissions?: string[];
    allBranches?: boolean;
  } = {},
) {
  return {
    id: 'membership-1',
    status: overrides.membershipStatus ?? 'ACTIVE',
    allBranches: overrides.allBranches ?? true,
    branches: [{ branchId: 'branch-1' }],
    organization: {
      id: ORG_ID,
      name: 'Sushi',
      slug: 'sushi',
      status: overrides.status ?? 'ACTIVE',
      timezone: 'America/Santiago',
      currency: 'CLP',
    },
    role: {
      id: 'role-1',
      name: 'Cajero',
      isSystem: overrides.isSystem ?? false,
      permissions: overrides.permissions ?? [],
    },
  };
}

describe('OrganizationGuard', () => {
  const findUnique = vi.fn();
  const prisma = { membership: { findUnique } } as unknown as PrismaService;
  const getAllAndOverride = vi.fn();
  const reflector = { getAllAndOverride } as unknown as Reflector;
  const guard = new OrganizationGuard(prisma, reflector);

  function contextFor(request: TenantRequest): ExecutionContext {
    return {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => () => undefined,
      getClass: () => class {},
    } as unknown as ExecutionContext;
  }

  beforeEach(() => {
    findUnique.mockReset();
    getAllAndOverride.mockReset().mockReturnValue(undefined);
  });

  it('responde 401 sin usuario autenticado', async () => {
    await expect(guard.canActivate(contextFor({ params: { organizationId: ORG_ID } }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('responde 404 con un id de local inválido, sin consultar la base de datos', async () => {
    await expect(
      guard.canActivate(contextFor({ user: USER, params: { organizationId: 'no-es-uuid' } })),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('responde 404 si el usuario no es miembro del local', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      guard.canActivate(contextFor({ user: USER, params: { organizationId: ORG_ID } })),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('busca la membresía del usuario en ese local exacto', async () => {
    findUnique.mockResolvedValue(membership());
    await guard.canActivate(contextFor({ user: USER, params: { organizationId: ORG_ID } }));
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId_userId: { organizationId: ORG_ID, userId: USER.id } } }),
    );
  });

  it('responde 403 si el local está suspendido', async () => {
    findUnique.mockResolvedValue(membership({ status: 'SUSPENDED' }));
    await expect(
      guard.canActivate(contextFor({ user: USER, params: { organizationId: ORG_ID } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('responde 403 si el acceso del miembro a este local está suspendido', async () => {
    findUnique.mockResolvedValue(membership({ membershipStatus: 'SUSPENDED' }));
    await expect(
      guard.canActivate(contextFor({ user: USER, params: { organizationId: ORG_ID } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('responde 403 si el rol no tiene el permiso exigido', async () => {
    getAllAndOverride.mockReturnValue(['audit.view']);
    findUnique.mockResolvedValue(membership({ permissions: ['members.manage'] }));
    await expect(
      guard.canActivate(contextFor({ user: USER, params: { organizationId: ORG_ID } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('deja pasar al rol de sistema aunque su lista de permisos esté vacía', async () => {
    getAllAndOverride.mockReturnValue(['audit.view']);
    findUnique.mockResolvedValue(membership({ isSystem: true }));
    await expect(guard.canActivate(contextFor({ user: USER, params: { organizationId: ORG_ID } }))).resolves.toBe(true);
  });

  it('deja el local verificado en la petición', async () => {
    getAllAndOverride.mockReturnValue(['audit.view']);
    findUnique.mockResolvedValue(membership({ permissions: ['audit.view'] }));
    const request: TenantRequest = { user: USER, params: { organizationId: ORG_ID } };
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.tenant).toMatchObject({
      organizationId: ORG_ID,
      userId: USER.id,
      membershipId: 'membership-1',
      role: { name: 'Cajero' },
    });
  });

  it('expone las sucursales asignadas de un miembro con acceso restringido', async () => {
    findUnique.mockResolvedValue(membership({ allBranches: false }));
    const request: TenantRequest = { user: USER, params: { organizationId: ORG_ID } };
    await guard.canActivate(contextFor(request));
    expect(request.tenant).toMatchObject({ allBranches: false, branchIds: ['branch-1'] });
  });

  it('el rol de sistema siempre tiene acceso a todas las sucursales', async () => {
    findUnique.mockResolvedValue(membership({ allBranches: false, isSystem: true }));
    const request: TenantRequest = { user: USER, params: { organizationId: ORG_ID } };
    await guard.canActivate(contextFor(request));
    expect(request.tenant?.allBranches).toBe(true);
  });
});
