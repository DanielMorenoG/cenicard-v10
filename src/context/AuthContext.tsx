import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getEsRecuperacion, setEsRecuperacion } from '../lib/recoveryFlag';

export type Usuario = {
  id: string;
  primer_nombre: string;
  segundo_nombre: string | null;
  primer_apellido: string;
  segundo_apellido: string | null;
  numero_cc: string;
  correo: string;
  celular: string | null;
  rol: 'aprendiz' | 'funcionario' | 'contratista' | 'admin';
  ficha_id: number | null;
  centro_formacion: string | null;
  regional: string | null;
  rh: string | null;
  fecha_vencimiento_carne: string | null;
  foto_url: string | null;
  estado_carne: 'activo' | 'bloqueado' | 'prestamo' | 'vencido';
  eps: string | null;
  condicion_medica: string | null;
  contacto_emergencia_nombre: string | null;
  contacto_emergencia_telefono: string | null;
  perfil_profesional: string | null;
  carnet_trasero_completado: boolean;
  activo: boolean;
  created_at: string;
  updated_at: string;
  fichas?: {
    codigo_ficha: string;
    nombre_programa: string;
    centro_formacion: string;
    regional: string;
  } | null;
};

const CACHE_KEY = 'cenicard_usuario_cache';

const guardarCache = async (u: Usuario) => {
  try { await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(u)); } catch {}
};
const leerCache = async (): Promise<Usuario | null> => {
  try { const r = await AsyncStorage.getItem(CACHE_KEY); return r ? JSON.parse(r) : null; } catch { return null; }
};
const limpiarCache = async () => {
  try { await AsyncStorage.removeItem(CACHE_KEY); } catch {}
};

type AuthContextType = {
  session: any;
  usuario: Usuario | null;
  cargando: boolean;
  offline: boolean;
  modoRecuperacion: boolean;
  cerrarSesion: () => Promise<void>;
  recargarUsuario: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  session: null, usuario: null, cargando: true,
  offline: false, modoRecuperacion: false,
  cerrarSesion: async () => {}, recargarUsuario: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session,          setSession]          = useState<any>(null);
  const [usuario,          setUsuario]          = useState<Usuario | null>(null);
  const [cargando,         setCargando]         = useState(true);
  const [offline,          setOffline]          = useState(false);
  const [modoRecuperacion, setModoRecuperacion] = useState(false);
  const realtimeChannelRef = useRef<any>(null);

  const cargarUsuario = async (uid: string, intentos = 3): Promise<void> => {
    for (let i = 0; i < intentos; i++) {
      try {
        const { data, error } = await supabase
          .from('usuarios')
          .select('*, fichas(codigo_ficha, nombre_programa, centro_formacion, regional)')
          .eq('id', uid)
          .maybeSingle();

        if (data) {
          const u = data as Usuario;
          if (u.fecha_vencimiento_carne && u.estado_carne === 'activo') {
            if (new Date(u.fecha_vencimiento_carne) < new Date()) {
              await supabase.from('usuarios').update({ estado_carne: 'vencido' }).eq('id', uid);
              u.estado_carne = 'vencido';
            }
          }
          setUsuario(u);
          setOffline(false);
          await guardarCache(u);
          return;
        }
        if (error) throw error;
      } catch (e: any) {
        const esErrorRed = e?.message?.includes('NetworkError') || e?.message?.includes('network') || e?.message?.includes('fetch');
        if (esErrorRed || i === intentos - 1) {
          const cached = await leerCache();
          if (cached) { setUsuario(cached); setOffline(true); return; }
        }
      }
      if (i < intentos - 1) await new Promise(r => setTimeout(r, 800));
    }
    const cached = await leerCache();
    if (cached) { setUsuario(cached); setOffline(true); }
    else setUsuario(null);
  };

  const suscribirRealtime = (uid: string) => {
    if (realtimeChannelRef.current) supabase.removeChannel(realtimeChannelRef.current);
    const channel = supabase
      .channel('usuario-perfil-' + uid)
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'usuarios', filter: 'id=eq.' + uid },
        async (payload) => {
          setUsuario(prev => {
            if (!prev) return prev;
            const updated = { ...prev, ...(payload.new as Partial<Usuario>) };
            guardarCache(updated);
            return updated;
          });
          setOffline(false);
        }
      )
      .subscribe();
    realtimeChannelRef.current = channel;
  };

  const recargarUsuario = async () => {
    if (session?.user?.id) await cargarUsuario(session.user.id);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user?.id) {
        cargarUsuario(session.user.id).finally(() => setCargando(false));
        suscribirRealtime(session.user.id);
      } else {
        leerCache().then(cached => {
          if (cached) setUsuario(cached);
          setCargando(false);
        });
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, sess) => {

      // ── Recuperación de contraseña ────────────────────────────────────────
      // PASSWORD_RECOVERY se dispara si detectSessionInUrl=true (no es nuestro caso)
      if (event === 'PASSWORD_RECOVERY') {
        setModoRecuperacion(true);
        setSession(null);
        return;
      }

      // ── SIGNED_IN desde link de recuperación ─────────────────────────────
      // Cuando detectSessionInUrl=false, setSession() dispara SIGNED_IN.
      // El flag global getEsRecuperacion() nos dice si vino de un link de reset.
      if (event === 'SIGNED_IN' && getEsRecuperacion()) {
        setEsRecuperacion(false);      // limpiar flag
        setModoRecuperacion(true);     // activar modo recuperación
        setSession(null);              // no mostrar AppNavigator
        return;
      }

      if (event === 'TOKEN_REFRESHED' && !sess) return;

      if (event === 'SIGNED_OUT') {
        setModoRecuperacion(false);
        setEsRecuperacion(false);
        setSession(null);
        setUsuario(null);
        limpiarCache();
        if (realtimeChannelRef.current) {
          supabase.removeChannel(realtimeChannelRef.current);
          realtimeChannelRef.current = null;
        }
        return;
      }

      setSession(sess);
      if (sess?.user?.id) {
        cargarUsuario(sess.user.id);
        suscribirRealtime(sess.user.id);
      } else {
        setUsuario(null);
      }
    });

    return () => {
      subscription.unsubscribe();
      if (realtimeChannelRef.current) supabase.removeChannel(realtimeChannelRef.current);
    };
  }, []);

  const cerrarSesion = async () => {
    if (realtimeChannelRef.current) {
      supabase.removeChannel(realtimeChannelRef.current);
      realtimeChannelRef.current = null;
    }
    await supabase.auth.signOut();
    await limpiarCache();
    setModoRecuperacion(false);
    setEsRecuperacion(false);
    setSession(null);
    setUsuario(null);
  };

  return (
    <AuthContext.Provider value={{ session, usuario, cargando, offline, modoRecuperacion, cerrarSesion, recargarUsuario }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);