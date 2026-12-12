// Prints a TEAM_USERS entry for one person. Usage: npm run team:hash -- you@example.org "Your Name" "password"
import { hashPassword } from "../api/_lib/auth.js";

const [email, name, password] = process.argv.slice(2);
if (!email || !name || !password || password.length < 10) {
  console.error('Usage: npm run team:hash -- you@example.org "Your Name" "a password of 10 or more characters"');
  process.exit(1);
}
console.log(JSON.stringify({ email, name, hash: await hashPassword(password) }));
