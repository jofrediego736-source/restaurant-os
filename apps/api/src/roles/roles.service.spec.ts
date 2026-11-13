import { ForbiddenException } from '@nestjs/common';
import { assertCanGrant } from './roles.service.js';

const owner = { isSystem: true, permissions: [] };
const admin = { isSystem: false, permissions: ['roles.manage', 'members.manage', 'audit.view'] };

describe('assertCanGrant', () => {
  it('permite otorgar permisos que uno tiene', () => {
    expect(() => assertCanGrant(admin, { isSystem: false, permissions: ['audit.view'] })).not.toThrow();
  });

  it('impide otorgar un permiso que uno no tiene', () => {
    expect(() => assertCanGrant(admin, { isSystem: false, permissions: ['organization.manage'] })).toThrow(
      ForbiddenException,
    );
  });

  it('solo el rol de sistema puede manejar el rol de sistema', () => {
    expect(() => assertCanGrant(admin, { isSystem: true, permissions: [] })).toThrow(ForbiddenException);
    expect(() => assertCanGrant(owner, { isSystem: true, permissions: [] })).not.toThrow();
  });

  it('ignora permisos guardados que ya no existen en el catálogo', () => {
    expect(() => assertCanGrant(admin, { isSystem: false, permissions: ['audit.view', 'permiso.retirado'] })).not.toThrow();
  });
});
