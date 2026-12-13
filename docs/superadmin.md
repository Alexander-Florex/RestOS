# Panel del super administrador

Panel para el dueño de RestOS (no para los restaurantes): ver los restaurantes de
esta instalación, dar de alta uno nuevo con su primer Administrador, crearles
usuarios, cambiarles la contraseña y dar de baja o reactivar su acceso.

- Dirección: `http://<servidor>/superadmin` (en desarrollo, `http://localhost:5173/superadmin`).
- **Ve solo los restaurantes de la base de este servidor.** Si cada local tiene su
  propia PC, cada panel ve solo el suyo.
- **No borra datos.** "Dar de baja" bloquea el login de todos los usuarios del
  restaurante y corta en el acto las sesiones y conexiones abiertas (mozos en
  servicio incluidos). Se puede reactivar.
- Todo queda en la auditoría del restaurante como "Super admin: <nombre>".

## Crear el primer super administrador

No hay usuarios de demo. Se crea por consola, en el servidor, con el backend compilado:

```bash
cd apps/backend
npm run build
npm run superadmin -- --crear --usuario alex --nombre "Alex"
```

La contraseña se pide por teclado y no se ve al escribirla (mínimo 12 caracteres).
En desarrollo, sin compilar: `npm run superadmin:dev -- ...`.

Otros comandos:

```bash
npm run superadmin -- --listar
npm run superadmin -- --clave --usuario alex        # contraseña nueva
npm run superadmin -- --desactivar --usuario alex   # corta su sesión en el acto
npm run superadmin -- --activar --usuario alex
```

## Seguridad

- Login propio (`POST /api/platform/auth/login`) con el mismo límite de intentos
  que el de los restaurantes (5 fallos → 10 minutos de bloqueo).
- Token propio de 4 horas, sin renovación. Un token de restaurante no entra al
  panel y el del panel no sirve en un restaurante.
- En el navegador el token vive en `sessionStorage`: cerrar la pestaña cierra la sesión.
- Un usuario de un restaurante dado de baja ve "El acceso de este restaurante está
  suspendido" **solo si escribió bien la contraseña**; si no, el mensaje es el genérico.
- Cambiar la contraseña de un usuario no cierra sus sesiones abiertas (no hay
  `tokenVersion`). Para sacarlo en el acto, desactivalo.
