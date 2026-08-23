import { useEffect, useRef, useState } from "react";

import { supabase, signIn, signOut } from "../storage";

export type UserRole = "user" | "contributor" | "admin";

export function useAuth(onLogout?: () => void) {
  const [user, setUser] = useState<any>(null);
  const [role, setRole] = useState<UserRole | null>(null);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);

  /*
   * Identifie la dernière synchronisation de session.
   * Une ancienne requête ne pourra jamais écraser
   * le résultat d'une session plus récente.
   */
  const syncRef = useRef(0);

  /*
   * Garde en mémoire le dernier rôle correctement chargé.
   */
  const roleRef = useRef<UserRole | null>(null);

  /* =========================================================
     CHARGEMENT DU ROLE
     ========================================================= */

  async function loadRole(
    userId: string,
    syncId: number,
  ) {
    const { data, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();

    /*
     * Une nouvelle session est déjà arrivée.
     * Ce résultat est donc obsolète.
     */
    if (syncRef.current !== syncId) {
      return;
    }

    /*
     * IMPORTANT :
     * une erreur temporaire ne doit pas faire disparaître
     * le rôle déjà connu.
     */
    if (error) {
      console.error("Erreur chargement rôle :", error);
      return;
    }

    const nextRole = data?.role;

    if (
      nextRole === "user" ||
      nextRole === "contributor" ||
      nextRole === "admin"
    ) {
      roleRef.current = nextRole;
      setRole(nextRole);
    }
  }

  /* =========================================================
     SYNCHRONISATION SESSION
     ========================================================= */

  async function applySession(nextUser: any) {
    const syncId = ++syncRef.current;

    const previousUserId = user?.id ?? null;
    const nextUserId = nextUser?.id ?? null;

    /*
     * Déconnexion réelle.
     */
    if (!nextUser) {
      setUser(null);
      roleRef.current = null;
      setRole(null);
      return;
    }

    /*
     * On conserve immédiatement l'utilisateur.
     */
    setUser(nextUser);

    /*
     * Si c'est toujours le même utilisateur et que nous
     * avons déjà son rôle, on ne l'efface surtout pas.
     */
    if (
      previousUserId === nextUserId &&
      roleRef.current !== null
    ) {
      setRole(roleRef.current);
    }

    /*
     * Recharge le rôle correspondant à cet utilisateur.
     */
    await loadRole(nextUserId, syncId);
  }

  /* =========================================================
     AUTH STATE
     ========================================================= */

  useEffect(() => {
    let cancelled = false;

    async function initializeAuth() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (cancelled) return;

supabase.auth.onAuthStateChange(
  (_event, session) => {
    console.log("AUTH EVENT", _event, session);

    if (cancelled) return;

    const nextUser = session?.user ?? null;

    void applySession(nextUser);
  },
);


      const nextUser = session?.user ?? null;

      /*
       * Pour l'initialisation, on traite directement
       * la session sans dépendre d'un ancien état React.
       */
      const syncId = ++syncRef.current;

      if (!nextUser) {
        setUser(null);
        roleRef.current = null;
        setRole(null);
        return;
      }

      setUser(nextUser);

      await loadRole(nextUser.id, syncId);
    }

    void initializeAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (cancelled) return;

        const nextUser = session?.user ?? null;

        void applySession(nextUser);
      },
    );

    return () => {
      cancelled = true;

      subscription.unsubscribe();

      /*
       * Invalide toute requête encore en cours.
       */
      syncRef.current += 1;
    };
  }, []);

  /* =========================================================
     LOGIN
     ========================================================= */

  async function handleLogin() {
    if (!loginEmail.trim() || !loginPassword) {
      setLoginError(
        "Veuillez saisir votre email et votre mot de passe.",
      );
      return;
    }

    setLoggingIn(true);
    setLoginError("");

    try {
      const { data, error } = await signIn(
        loginEmail,
        loginPassword,
      );

      if (error || !data.user) {
        setLoginError("Email ou mot de passe incorrect.");
        return;
      }

      /*
       * IMPORTANT :
       * onAuthStateChange s'occupe du chargement de la session
       * et du rôle.
       *
       * Pas de deuxième loadRole() ici.
       */
      setLoginEmail("");
      setLoginPassword("");
      setShowLogin(false);
    } catch (error) {
      console.error(
        "Erreur lors de la connexion :",
        error,
      );

      setLoginError(
        "Impossible de se connecter. Veuillez réessayer.",
      );
    } finally {
      setLoggingIn(false);
    }
  }

  /* =========================================================
     LOGOUT
     ========================================================= */

  async function handleLogout() {
    try {
      /*
       * Invalide immédiatement les requêtes précédentes.
       */
      syncRef.current += 1;

      await signOut();

      setUser(null);
      roleRef.current = null;
      setRole(null);

      onLogout?.();
    } catch (error) {
      console.error(
        "Erreur lors de la déconnexion :",
        error,
      );
    }
  }

  /* =========================================================
     PERMISSIONS
     ========================================================= */

  /*
   * ADMIN UNIQUEMENT
   */
  const isAdmin = role === "admin";

  /*
   * CONTRIBUTOR + ADMIN
   */
  const isContributor =
    role === "contributor" ||
    role === "admin";

  /*
   * USER + CONTRIBUTOR + ADMIN
   *
   * Chacun gère ses propres réglages héros.
   */
  const canManageHeroes =
    role === "user" ||
    role === "contributor" ||
    role === "admin";

  /*
   * CONTRIBUTOR + ADMIN
   *
   * Permet d'ajouter un combat passé.
   */
  const canAddCombat = isContributor;

  /* =========================================================
     RETURN
     ========================================================= */

  return {
    user,

    role,

    isAdmin,
    isContributor,

    canManageHeroes,
    canAddCombat,

    loginEmail,
    setLoginEmail,

    loginPassword,
    setLoginPassword,

    loginError,
    setLoginError,

    showLogin,
    setShowLogin,

    loggingIn,

    handleLogin,
    handleLogout,
  };
}