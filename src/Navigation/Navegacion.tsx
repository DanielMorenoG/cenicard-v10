import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';
import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { setEsRecuperacion } from '../lib/recoveryFlag';
import { supabase } from '../lib/supabase';

// Auth screens
import Login             from '../Componentes/Login';
import NuevaPassword     from '../Componentes/NuevaPassword';
import RecuperarPassword from '../Componentes/RecuperarPassword';
import PageRegistro      from '../pages/PageRegistro';

// App screens
import EditarPerfilComp   from '../Componentes/EditarPerfil';
import PageCarnet         from '../pages/PageCarnet';
import PageInicio         from '../pages/PageInicio';
import PageNotificaciones from '../pages/PageNotificaciones';
import PageServicios      from '../pages/PageServicios';

const AuthStack = createNativeStackNavigator();
const AppStack  = createNativeStackNavigator();

export const navigationRef = createNavigationContainerRef<any>();

// Flag importado desde lib/recoveryFlag para evitar dependencia circular

function AuthNavigator({ irANuevaPassword }: { irANuevaPassword: boolean }) {
  return (
    <AuthStack.Navigator
      screenOptions={{ headerShown: false, animation: 'fade', animationDuration: 200 }}
      initialRouteName={irANuevaPassword ? 'NuevaPassword' : 'Login'}
    >
      <AuthStack.Screen name="Login"             component={Login} />
      <AuthStack.Screen name="Registro"          component={PageRegistro} />
      <AuthStack.Screen name="RecuperarPassword" component={RecuperarPassword} />
      <AuthStack.Screen name="NuevaPassword"     component={NuevaPassword} />
    </AuthStack.Navigator>
  );
}

function AppNavigator() {
  return (
    <AppStack.Navigator
      screenOptions={{ headerShown: false, animation: 'fade', animationDuration: 200 }}
    >
      <AppStack.Screen name="PageInicio"     component={PageInicio} />
      <AppStack.Screen name="Servicios"      component={PageServicios} />
      <AppStack.Screen name="Carnet"         component={PageCarnet} />
      <AppStack.Screen name="Notificaciones" component={PageNotificaciones} />
      <AppStack.Screen name="EditarPerfil"   component={EditarPerfilComp} />
    </AppStack.Navigator>
  );
}

export default function Navegacion() {
  const { session, cargando, modoRecuperacion } = useAuth();

  useEffect(() => {
    const handleURL = async (url: string | null) => {
      if (!url) return;

      const tieneTokens = url.includes('access_token') &&
        (url.includes('type=recovery') || url.includes('reset-password'));

      if (!tieneTokens) return;

      const parteTokens = url.includes('#') ? url.split('#')[1] : url.split('?')[1];
      if (!parteTokens) return;

      const params: Record<string, string> = {};
      parteTokens.split('&').forEach(pair => {
        const [k, v] = pair.split('=');
        if (k && v) params[k] = decodeURIComponent(v);
      });

      const accessToken  = params['access_token'];
      const refreshToken = params['refresh_token'];
      if (!accessToken || !refreshToken) return;

      // ── CLAVE: marcar recuperacion ANTES de setSession ──────────────────────
      // Así cuando AuthContext reciba SIGNED_IN ya sabe que es recuperación
      setEsRecuperacion(true);

      await supabase.auth.setSession({
        access_token:  accessToken,
        refresh_token: refreshToken,
      });
    };

    const sub = Linking.addEventListener('url', ({ url }) => handleURL(url));
    Linking.getInitialURL().then(handleURL);

    return () => sub.remove();
  }, []);

  if (cargando) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#007832' }}>
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef}>
      {session && !modoRecuperacion
        ? <AppNavigator />
        : <AuthNavigator irANuevaPassword={modoRecuperacion} />
      }
    </NavigationContainer>
  );
}