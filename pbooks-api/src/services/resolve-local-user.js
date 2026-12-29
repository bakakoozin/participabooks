export async function resolveLocalUser(User, { subject, email, pseudo, role }) {
  let user = await User.findByZitadelSubject(subject);
  if (user) return { ...user, role };

  user = await User.findUnlinkedByEmail(email);
  if (user) {
    try {
      await User.attachZitadelSubject(user.id, subject);
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
    }
    const linked = await User.findByZitadelSubject(subject);
    if (!linked || linked.id !== user.id) {
      throw new Error("Impossible de rattacher le profil a ce compte.");
    }
    return { ...linked, role };
  }

  try {
    const id = await User.createZitadelUser({ subject, email, pseudo });
    const created = await User.findById(id);
    if (!created) throw new Error("Profil cree introuvable.");
    return { ...created, role };
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw error;
    const linked = await User.findByZitadelSubject(subject);
    if (!linked) throw error;
    return { ...linked, role };
  }
}