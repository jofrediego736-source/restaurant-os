import {
  ALL_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  PERMISSIONS,
  effectivePermissions,
  hasPermission,
  isPermission,
} from './permissions.js';
import { DEFAULT_ROLE_TEMPLATES, buildDefaultRoles } from './role-templates.js';

describe('Catálogo de permisos', () => {
  it('no tiene claves repetidas', () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });

  it('reconoce solo permisos del catálogo', () => {
    expect(isPermission('roles.manage')).toBe(true);
    expect(isPermission('permiso.inventado')).toBe(false);
  });
});

describe('PERMISSION_DESCRIPTIONS', () => {
  it('describe cada permiso del catálogo', () => {
    for (const permission of ALL_PERMISSIONS) {
      expect(PERMISSION_DESCRIPTIONS[permission]).toEqual(expect.any(String));
    }
  });
});

describe('hasPermission', () => {
  it('un rol de sistema tiene todos los permisos aunque su lista esté vacía', () => {
    const owner = { isSystem: true, permissions: [] };
    for (const permission of ALL_PERMISSIONS) {
      expect(hasPermission(owner, permission)).toBe(true);
    }
  });

  it('un rol normal solo tiene los permisos asignados', () => {
    const role = { isSystem: false, permissions: [PERMISSIONS.MEMBERS_MANAGE] };
    expect(hasPermission(role, PERMISSIONS.MEMBERS_MANAGE)).toBe(true);
    expect(hasPermission(role, PERMISSIONS.ROLES_MANAGE)).toBe(false);
  });
});

describe('effectivePermissions', () => {
  it('el rol de sistema recibe todo el catálogo', () => {
    expect(effectivePermissions({ isSystem: true, permissions: [] })).toEqual([...ALL_PERMISSIONS]);
  });

  it('descarta permisos guardados que ya no existen en el catálogo', () => {
    expect(effectivePermissions({ isSystem: false, permissions: ['audit.view', 'permiso.retirado'] })).toEqual([
      'audit.view',
    ]);
  });
});

describe('Plantillas de roles iniciales', () => {
  it('tienen nombres únicos', () => {
    const names = DEFAULT_ROLE_TEMPLATES.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('incluyen exactamente un rol de sistema: Dueño', () => {
    const system = DEFAULT_ROLE_TEMPLATES.filter((t) => t.isSystem);
    expect(system.map((t) => t.name)).toEqual(['Dueño']);
  });

  it('solo usan permisos que existen en el catálogo', () => {
    for (const template of DEFAULT_ROLE_TEMPLATES) {
      for (const permission of template.permissions) {
        expect(isPermission(permission)).toBe(true);
      }
    }
  });

  it('respetan los límites de largo de la base de datos', () => {
    for (const template of DEFAULT_ROLE_TEMPLATES) {
      expect(template.name.length).toBeLessThanOrEqual(60);
      expect(template.description.length).toBeLessThanOrEqual(255);
    }
  });

  it('buildDefaultRoles asigna la organización y copia los permisos', () => {
    const roles = buildDefaultRoles('org-1');
    expect(roles).toHaveLength(DEFAULT_ROLE_TEMPLATES.length);
    expect(roles.every((r) => r.organizationId === 'org-1')).toBe(true);
    (roles[1].permissions as string[]).push('mutado');
    expect(DEFAULT_ROLE_TEMPLATES[1].permissions).not.toContain('mutado');
  });
});
