/**
 * Respuestas de la API que usa el panel. Escritas a mano: la documentación Swagger de la API
 * describe los cuerpos que se envían, pero no las respuestas.
 */

export type OrganizationStatus = "ACTIVE" | "SUSPENDED";

/** Un local del usuario, con su rol y sus permisos efectivos en él (GET /auth/me). */
export type MyOrganization = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  membershipStatus: "ACTIVE" | "SUSPENDED";
  role: { id: string; name: string; isSystem: boolean };
  permissions: string[];
};

export type Me = {
  id: string;
  email: string;
  name: string;
  organizations: MyOrganization[];
};

/** POST /auth/sign-in: con segundo factor activo, solo { mfaRequired: true }. */
export type SignInResponse = Me | { mfaRequired: true };

export type Branch = {
  id: string;
  name: string;
  addressLine: string | null;
  commune: string | null;
  city: string | null;
  phone: string | null;
  isActive: boolean;
  acceptingOrders: boolean;
};
