/**
 * No HTTP route sets Firebase custom claims. `POST /api/v1/auth/set-custom-claims` let any signed-in
 * account write any claims (`role`, `permissions`, `subscription`, …) on itself with the Admin SDK,
 * and every later ID token of the account carried them. Custom claims are written by the server
 * only (`UserService.setCustomClaims`, `FirebaseAdminService.setCustomClaims`), never from a request.
 */
import { join } from 'node:path';
import { routeTable } from '../../../test/support/route-table';
import { FirebaseAdminService } from '../firebase/services/firebase-admin.service';
import { AuthController } from './auth.controller';
import { AuthOrchestratorService } from './services/auth-orchestrator.service';
import { UserService } from './services/user.service';

const customClaimsMethods = (type: { prototype: object }) =>
  Object.getOwnPropertyNames(type.prototype).filter((name) =>
    /custom-?claims/i.test(name),
  );

describe('custom claims are not settable over HTTP', () => {
  const routes = routeTable(join(__dirname, '..', '..'));

  it('reads the auth routes (control)', () => {
    expect(routes).toContain('POST /api/v1/auth/login');
    expect(routes).toContain('POST /api/v1/auth/resend-verification-email');
  });

  it('has no POST /api/v1/auth/set-custom-claims route', () => {
    expect(
      routes.filter((route) => route === 'POST /api/v1/auth/set-custom-claims'),
    ).toEqual([]);
  });

  it('has no route about custom claims at all', () => {
    expect(routes.filter((route) => /custom-?claims/i.test(route))).toEqual([]);
  });

  it('AuthController has no custom-claims handler', () => {
    expect(customClaimsMethods(AuthController)).toEqual([]);
  });

  it('AuthOrchestratorService has no custom-claims method', () => {
    expect(customClaimsMethods(AuthOrchestratorService)).toEqual([]);
  });

  it('keeps the server-side writers (UserService, FirebaseAdminService)', () => {
    expect(customClaimsMethods(UserService)).toContain('setCustomClaims');
    expect(customClaimsMethods(FirebaseAdminService)).toContain(
      'setCustomClaims',
    );
  });
});
