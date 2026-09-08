/**
 * Sets the dashboard's login: e-mail, password and name.
 *
 * There is no password screen in the product. With one operator, user
 * management would be a screen nobody opens twice — so this script is the
 * supported way, and it is what `docs/DEPLOY.md` points at for creating the
 * first user in production.
 *
 * Unlike re-running the seed, it touches NOTHING but the user row. That matters
 * once a database holds a real connected store: the seed rewrites the demo
 * store and resets the password as a side effect, and neither is what someone
 * changing their own login is asking for.
 *
 * Usage (local):
 *   ADMIN_EMAIL=voce@exemplo.com ADMIN_PASSWORD='...' npm run db:admin -w @folha/api
 *
 * Usage (production) — point DATABASE_URL at the Supabase DIRECT_URL:
 *   DATABASE_URL='postgresql://...' ADMIN_EMAIL=... ADMIN_PASSWORD='...' \
 *     npm run db:admin -w @folha/api
 */
import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';

/** Same cost the seed uses, so every hash in the table was made the same way. */
const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;

const prisma = new PrismaClient();

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `${name} não foi informado. Exemplo:\n` +
        `  ADMIN_EMAIL=voce@exemplo.com ADMIN_PASSWORD='sua-senha' npm run db:admin -w @folha/api`,
    );
  }
  return value;
}

async function main(): Promise<void> {
  const email = required('ADMIN_EMAIL').toLowerCase();
  const password = required('ADMIN_PASSWORD');
  const name = process.env.ADMIN_NAME?.trim() || 'Administrador';

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error(`"${email}" não parece um e-mail válido.`);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`A senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }

  const passwordHash = await hash(password, BCRYPT_ROUNDS);
  const users = await prisma.user.findMany({
    select: { id: true, email: true },
    orderBy: { createdAt: 'asc' },
  });

  const sameEmail = users.find((user) => user.email.toLowerCase() === email);

  if (sameEmail) {
    await prisma.user.update({
      where: { id: sameEmail.id },
      data: { passwordHash, name, isActive: true },
    });
    console.log(`Senha atualizada para ${email}.`);
  } else if (users.length === 1) {
    // The "change my login" case: one operator renaming their own account.
    // Creating a second user here would silently leave the old credentials
    // working, which is the opposite of what changing a password is for.
    const [only] = users;
    await prisma.user.update({
      where: { id: only.id },
      data: { email, passwordHash, name, isActive: true },
    });
    console.log(`Login alterado de ${only.email} para ${email}, com senha nova.`);
  } else if (users.length === 0) {
    await prisma.user.create({
      data: { email, passwordHash, name, role: 'OWNER' },
    });
    console.log(`Usuário ${email} criado.`);
  } else {
    throw new Error(
      `Existem ${users.length} usuários e nenhum com o e-mail ${email}: ` +
        `${users.map((user) => user.email).join(', ')}.\n` +
        'Informe o e-mail exato de quem deve ser alterado, para não criar uma conta a mais.',
    );
  }

  const remaining = await prisma.user.findMany({
    select: { email: true, role: true, isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  console.log('\nContas que podem entrar no painel:');
  for (const user of remaining) {
    console.log(`  ${user.email} (${user.role})${user.isActive ? '' : ' — INATIVA'}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
