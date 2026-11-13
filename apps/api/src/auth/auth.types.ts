/** Usuario autenticado disponible en cada petición (`@CurrentUser()`). */
export type AuthUser = {
  id: string;
  email: string;
  name: string;
};

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
  }
}
