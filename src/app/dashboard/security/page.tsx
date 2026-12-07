
"use client"

import React, { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Shield, Fingerprint, Smartphone, History, Lock, Key, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { useAuth, useUser, useFirestore, useDoc } from '@/firebase';
import { updatePassword, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { useI18n } from '@/lib/i18n/context';
import { registerBiometrics, encryptLocalData } from '@/lib/webauthn';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { getLoginSessions, trackLoginSession, cleanAndRefreshSessions } from '@/lib/sessionTracking';

export default function SecurityPage() {
  const { user } = useUser();
  const auth = useAuth();
  const { t } = useI18n();
  const db = useFirestore();
  const userDocRef = useMemo(() => user ? doc(db, 'users', user.uid) : null, [db, user]);
  const { data: userData } = useDoc(userDocRef);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [verifyRevealOpen, setVerifyRevealOpen] = useState(false);
  const [verifyRevealInput, setVerifyRevealInput] = useState('');
  const [showVerifyRevealInput, setShowVerifyRevealInput] = useState(false);
  const [isVerifyingReveal, setIsVerifyingReveal] = useState(false);

  const [isBioLoading, setIsBioLoading] = useState(false);
  const [bioPasswordOpen, setBioPasswordOpen] = useState(false);
  const [bioPassword, setBioPassword] = useState('');
  const [showBioPassword, setShowBioPassword] = useState(false);
  const [sessions, setSessions] = useState<any[]>([]);

  useEffect(() => {
    if (!user?.uid) return;

    cleanAndRefreshSessions(user.uid).then(async (result) => {
      if (result.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        let retried = await getLoginSessions(user.uid);
        if (retried.length === 0) {
          await trackLoginSession(user.uid, true);
          retried = await getLoginSessions(user.uid);
        }
        setSessions(retried);
      } else {
        setSessions(result);
      }
    });
  }, [user?.uid]);

  const handleToggleRevealPassword = () => {
    if (isPasswordVisible) {
      setIsPasswordVisible(false);
      return;
    }
    if (revealedPassword) {
      setIsPasswordVisible(true);
      return;
    }
    setVerifyRevealInput('');
    setShowVerifyRevealInput(false);
    setVerifyRevealOpen(true);
  };

  const handleConfirmRevealPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !user?.email || !verifyRevealInput) return;
    setIsVerifyingReveal(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, verifyRevealInput);
      await reauthenticateWithCredential(auth.currentUser, credential);
      setRevealedPassword(verifyRevealInput);
      setIsPasswordVisible(true);
      setVerifyRevealOpen(false);
      setVerifyRevealInput('');
      toast({
        title: "Identidad verificada",
        description: "Tu contraseña actual ahora es visible.",
      });
    } catch {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: "La contraseña ingresada es incorrecta.",
      });
    } finally {
      setIsVerifyingReveal(false);
    }
  };

  const handleUpdatePassword = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!auth.currentUser || !user?.email) return;

    if (!currentPassword) {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: "Ingresa tu contraseña actual para confirmar el cambio.",
      });
      return;
    }

    if (!newPassword || newPassword.length < 6) {
      toast({ 
        variant: "destructive", 
        title: t.common.error, 
        description: t.security.err_weak_pass 
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: "La confirmación de la nueva contraseña no coincide.",
      });
      return;
    }

    setIsUpdating(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
      await updatePassword(auth.currentUser, newPassword);

      if (typeof window !== 'undefined') {
        const storedBio = localStorage.getItem('AeonBank_BioAuth');
        if (storedBio) {
          try {
            const parsed = JSON.parse(storedBio);
            if (parsed.email === user.email) {
              localStorage.setItem(
                'AeonBank_BioAuth',
                JSON.stringify({ ...parsed, enc: encryptLocalData(newPassword) })
              );
            }
          } catch {}
        }
      }

      if (revealedPassword !== null) {
        setRevealedPassword(newPassword);
      }

      toast({ title: t.security.success_pass });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: any) {
      const msg =
        error?.code === 'auth/wrong-password' || error?.code === 'auth/invalid-credential'
          ? 'La contraseña actual es incorrecta.'
          : error?.message || t.security.err_reauth;
      toast({ 
        variant: "destructive", 
        title: t.common.error, 
        description: msg 
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleToggleBiometrics = async (checked: boolean) => {
    if (!user) return;
    
    if (checked) {
      // Turn ON biometrics requires password confirmation first
      setBioPasswordOpen(true);
      return;
    }

    // Turn OFF biometrics
    setIsBioLoading(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        biometricsEnabled: false,
        biometricCredentialId: null
      });
      localStorage.removeItem('AeonBank_BioAuth');
      toast({ title: "Biometría Desactivada" });
    } catch (error: any) {
      toast({ variant: "destructive", title: t.common.error, description: error.message });
    } finally {
      setIsBioLoading(false);
    }
  };

  const handleToggleSms = async (checked: boolean) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'users', user.uid), { smsAuthEnabled: checked });
      toast({ title: t.common.success, description: "Preferencia de SMS actualizada" });
    } catch (error: any) {
      toast({ variant: "destructive", title: t.common.error, description: error.message });
    }
  };

  const handleToggleAuthApp = async (checked: boolean) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'users', user.uid), { authAppEnabled: checked });
      toast({ title: t.common.success, description: "Preferencia de Auth App actualizada" });
    } catch (error: any) {
      toast({ variant: "destructive", title: t.common.error, description: error.message });
    }
  };

  const handleConfirmBioPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;
    
    setIsBioLoading(true);
    try {
      // 1. Verify password is correct by re-authenticating
      await signInWithEmailAndPassword(auth, user.email, bioPassword);
      
      // 2. Register WebAuthn passkey
      const credentialId = await registerBiometrics(user.uid, user.email);
      
      // 3. Update Firestore
      await updateDoc(doc(db, 'users', user.uid), {
        biometricsEnabled: true,
        biometricCredentialId: credentialId
      });

      // 4. Store encrypted credential locally
      const encryptedPassword = encryptLocalData(bioPassword);
      localStorage.setItem('AeonBank_BioAuth', JSON.stringify({
        email: user.email,
        enc: encryptedPassword,
        id: credentialId
      }));

      toast({ title: "Biometría Activada", description: "Tu dispositivo ha sido enlazado exitosamente." });
      setBioPasswordOpen(false);
      setBioPassword('');
    } catch (error: any) {
      console.error(error);
      toast({
        variant: "destructive",
        title: "Error de Verificación",
        description: "Contraseña incorrecta o registro biométrico cancelado."
      });
    } finally {
      setIsBioLoading(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div>
        <h1 className="text-3xl font-headline font-bold">{t.security.title}</h1>
        <p className="text-muted-foreground">{t.security.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="space-y-6">
          <Card className="glass border-primary/5">
            <CardHeader>
              <div className="flex items-center gap-2 mb-1">
                <Lock className="text-primary" size={20} />
                <CardTitle className="text-xl font-headline font-bold">{t.security.change_password}</CardTitle>
              </div>
              <CardDescription>{t.security.change_password_desc}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2 pb-4 border-b border-white/10">
                <Label>Tu Contraseña Actual</Label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Key className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      type={isPasswordVisible && revealedPassword ? "text" : "password"}
                      value={isPasswordVisible && revealedPassword ? revealedPassword : "••••••••••••"}
                      readOnly
                      className="pl-10 bg-white/5 border-white/10 font-mono"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleToggleRevealPassword}
                    className="gap-2 shrink-0"
                  >
                    {isPasswordVisible ? <EyeOff size={16} /> : <Eye size={16} />}
                    {isPasswordVisible ? "Ocultar" : "Ver contraseña"}
                  </Button>
                </div>
              </div>

              <form onSubmit={handleUpdatePassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="current-pass">Contraseña Actual</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="current-pass"
                      type={showCurrentPassword ? "text" : "password"}
                      placeholder="Ingresa tu contraseña actual"
                      className="pl-10 pr-10 bg-white/5 border-white/10"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={showCurrentPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    >
                      {showCurrentPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="new-pass">{t.security.new_password}</Label>
                  <div className="relative">
                    <Key className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input 
                      id="new-pass" 
                      type={showNewPassword ? "text" : "password"} 
                      placeholder={t.security.new_password_ph} 
                      className="pl-10 pr-10 bg-white/5 border-white/10"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={showNewPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    >
                      {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirm-pass">Confirmar Nueva Contraseña</Label>
                  <div className="relative">
                    <Key className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="confirm-pass"
                      type={showConfirmPassword ? "text" : "password"}
                      placeholder="Repite la nueva contraseña"
                      className="pl-10 pr-10 bg-white/5 border-white/10"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={showConfirmPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    >
                      {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <Button 
                  type="submit"
                  className="w-full glow-indigo" 
                  disabled={isUpdating}
                >
                  {isUpdating ? t.security.updating : t.security.update_password}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="glass border-primary/5">
            <CardHeader>
              <div className="flex items-center gap-2 mb-1">
                <Smartphone className="text-accent" size={20} />
                <CardTitle className="text-xl font-headline font-bold">{t.security.tfa}</CardTitle>
              </div>
              <CardDescription>{t.security.tfa_desc}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-base">{t.security.sms}</Label>
                  <p className="text-xs text-muted-foreground">{t.security.sms_desc}</p>
                </div>
                <Switch 
                  checked={!!userData?.smsAuthEnabled}
                  onCheckedChange={handleToggleSms}
                />
              </div>
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-base">{t.security.auth_app}</Label>
                  <p className="text-xs text-muted-foreground">{t.security.auth_app_desc}</p>
                </div>
                <Switch 
                  checked={!!userData?.authAppEnabled}
                  onCheckedChange={handleToggleAuthApp}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="glass border-primary/5">
            <CardHeader>
              <div className="flex items-center gap-2 mb-1">
                <Fingerprint className="text-primary" size={20} />
                <CardTitle className="text-xl font-headline font-bold">{t.security.biometrics}</CardTitle>
              </div>
              <CardDescription>{t.security.biometrics_desc}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-base">{t.security.enable_biometrics}</Label>
                  <p className="text-xs text-muted-foreground">{t.security.enable_biometrics_desc}</p>
                </div>
                <Switch 
                  checked={!!userData?.biometricsEnabled}
                  onCheckedChange={handleToggleBiometrics}
                  disabled={isBioLoading}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="glass border-primary/5">
            <CardHeader>
              <div className="flex items-center gap-2 mb-1">
                <History className="text-muted-foreground" size={20} />
                <CardTitle className="text-xl font-headline font-bold">{t.security.recent}</CardTitle>
              </div>
              <CardDescription>{t.security.recent_desc}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {sessions.length > 0 ? sessions.map((session, i) => {
                  let timeFormatted = i === 0 ? t.security.just_now : 'Reciente';
                  if (session.timestamp?.toDate) {
                    try {
                      timeFormatted = session.timestamp.toDate().toLocaleString('es-ES', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit'
                      });
                    } catch (_) {}
                  }

                  return (
                    <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-white/5 border border-white/5">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium">{session.device || 'Dispositivo Desconocido'}</span>
                        <span className="text-[10px] text-muted-foreground">{session.location || 'Ubicación Desconocida'} • {timeFormatted}</span>
                      </div>
                      <Badge variant={session.status === 'Success' ? "secondary" : "destructive"} className="text-[10px] h-4">
                        {session.status === 'Success' ? t.security.success : t.security.failed}
                      </Badge>
                    </div>
                  );
                }) : (
                  <div className="text-sm text-muted-foreground text-center py-4">No hay actividad reciente</div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={bioPasswordOpen} onOpenChange={setBioPasswordOpen}>
        <DialogContent className="glass border-white/10 sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Confirmar Identidad</DialogTitle>
            <DialogDescription>
              Por seguridad, ingresa tu contraseña actual para habilitar el acceso con huella o rostro.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmBioPassword} className="space-y-4">
            <div className="space-y-2">
              <Label>Contraseña</Label>
              <div className="relative">
                <Input 
                  type={showBioPassword ? "text" : "password"} 
                  value={bioPassword} 
                  onChange={e => setBioPassword(e.target.value)}
                  placeholder="Ingresa tu contraseña"
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowBioPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showBioPassword ? "Ocultar contraseña" : "Ver contraseña"}
                >
                  {showBioPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setBioPasswordOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={isBioLoading} className="glow-indigo">
                {isBioLoading ? "Verificando..." : "Confirmar y Activar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={verifyRevealOpen} onOpenChange={setVerifyRevealOpen}>
        <DialogContent className="glass border-white/10 sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Verificar Identidad</DialogTitle>
            <DialogDescription>
              Ingresa tu contraseña actual para visualizarla en pantalla.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmRevealPassword} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="security-reveal-pwd">Contraseña de tu cuenta</Label>
              <div className="relative">
                <Input
                  id="security-reveal-pwd"
                  type={showVerifyRevealInput ? "text" : "password"}
                  placeholder="Ingresa tu contraseña"
                  value={verifyRevealInput}
                  onChange={(e) => setVerifyRevealInput(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowVerifyRevealInput((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showVerifyRevealInput ? "Ocultar contraseña" : "Ver contraseña"}
                >
                  {showVerifyRevealInput ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setVerifyRevealOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="glow-indigo" disabled={isVerifyingReveal}>
                {isVerifyingReveal ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
                Verificar y Mostrar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
