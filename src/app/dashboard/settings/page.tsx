
"use client"

import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  User, 
  Settings, 
  Bell, 
  Globe, 
  Mail, 
  Loader2, 
  Check, 
  Palette,
  Eye,
  EyeOff,
  ShieldCheck,
  Camera,
  Lock,
  Key
} from 'lucide-react';
import { useUser, useFirestore, useDoc, useAuth } from '@/firebase';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { encryptLocalData } from '@/lib/webauthn';
import { doc, updateDoc } from 'firebase/firestore';
import { toast } from '@/hooks/use-toast';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/lib/i18n/context';

export default function SettingsPage() {
  const { user } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const { t } = useI18n();
  const userRef = useMemo(() => (user ? doc(db, 'users', user.uid) : null), [db, user]);
  const { data: userData, loading } = useDoc(userRef);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [profilePicture, setProfilePicture] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Estado para Ver Contraseña Actual (verificando con contraseña, sin códigos SMS/correo)
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyPasswordInput, setVerifyPasswordInput] = useState('');
  const [showVerifyInput, setShowVerifyInput] = useState(false);
  const [isVerifyingPwd, setIsVerifyingPwd] = useState(false);

  // Estado para Cambiar Contraseña en Perfil
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [isChangingPwd, setIsChangingPwd] = useState(false);

  const handleToggleRevealPassword = () => {
    if (isPasswordVisible) {
      setIsPasswordVisible(false);
      return;
    }
    if (revealedPassword) {
      setIsPasswordVisible(true);
      return;
    }
    setVerifyPasswordInput('');
    setShowVerifyInput(false);
    setVerifyModalOpen(true);
  };

  const handleVerifyToReveal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !user?.email || !verifyPasswordInput) return;
    setIsVerifyingPwd(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, verifyPasswordInput);
      await reauthenticateWithCredential(auth.currentUser, credential);
      setRevealedPassword(verifyPasswordInput);
      setIsPasswordVisible(true);
      setVerifyModalOpen(false);
      setVerifyPasswordInput('');
      toast({
        title: 'Identidad verificada',
        description: 'Tu contraseña actual ahora es visible.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t.common.error,
        description: 'La contraseña ingresada es incorrecta.',
      });
    } finally {
      setIsVerifyingPwd(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !user?.email) return;

    if (!currentPassword) {
      toast({
        variant: 'destructive',
        title: t.common.error,
        description: 'Ingresa tu contraseña actual para verificar tu identidad.',
      });
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      toast({
        variant: 'destructive',
        title: t.common.error,
        description: 'La nueva contraseña debe tener al menos 6 caracteres.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({
        variant: 'destructive',
        title: t.common.error,
        description: 'La confirmación de la nueva contraseña no coincide.',
      });
      return;
    }

    setIsChangingPwd(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
      await updatePassword(auth.currentUser, newPassword);

      // Si tiene biometría local vinculada a este correo, actualizar su credencial cifrada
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

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        title: 'Contraseña actualizada',
        description: 'Tu nueva contraseña se ha guardado exitosamente.',
      });
    } catch (error: any) {
      const msg =
        error?.code === 'auth/wrong-password' || error?.code === 'auth/invalid-credential'
          ? 'La contraseña actual ingresada es incorrecta.'
          : error?.message || 'No se pudo actualizar la contraseña.';
      toast({
        variant: 'destructive',
        title: t.common.error,
        description: msg,
      });
    } finally {
      setIsChangingPwd(false);
    }
  };

  useEffect(() => {
    if (userData) {
      setName(userData.fullName || '');
      setPhone(userData.phoneNumber || '');
      setProfilePicture(userData.profilePicture || '');
    }
  }, [userData]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 500 * 1024) { // 500KB max to avoid Firestore 1MB doc limit
      toast({ variant: "destructive", title: t.common.error, description: "La imagen debe pesar menos de 500KB" });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      setProfilePicture(event.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleUpdateProfile = async () => {
    if (!user || !name) return;
    setIsSaving(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        fullName: name,
        phoneNumber: phone,
        profilePicture: profilePicture
      });
      toast({ title: t.settings.success_profile, description: t.settings.success_profile_desc });
    } catch (error) {
      toast({ variant: "destructive", title: t.common.error, description: t.settings.err_profile });
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary h-10 w-10" /></div>;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div>
        <h1 className="text-3xl font-headline font-bold">{t.settings.title}</h1>
        <p className="text-muted-foreground">{t.settings.subtitle}</p>
      </div>

      <Tabs defaultValue="profile" className="w-full">
        <TabsList className="bg-muted/30 border border-white/5 p-1">
          <TabsTrigger value="profile" className="gap-2"><User size={14} /> {t.settings.profile_tab}</TabsTrigger>
          <TabsTrigger value="notifications" className="gap-2"><Bell size={14} /> {t.settings.notif_tab}</TabsTrigger>
          <TabsTrigger value="regional" className="gap-2"><Globe size={14} /> {t.settings.regional_tab}</TabsTrigger>
          <TabsTrigger value="appearance" className="gap-2"><Palette size={14} /> {t.settings.appear_tab}</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <Card className="lg:col-span-1 glass border-primary/5">
              <CardHeader className="text-center">
                <div className="relative w-24 h-24 mx-auto mb-4 group cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                  <Avatar className="h-24 w-24 border-4 border-primary/20">
                    <AvatarImage src={profilePicture || `https://picsum.photos/seed/${user?.uid}/200/200`} className="object-cover" />
                    <AvatarFallback>{name.substring(0,2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div className="absolute inset-0 bg-black/60 rounded-full flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <Camera size={20} className="text-white mb-1" />
                    <span className="text-[9px] font-bold text-white uppercase tracking-wider">Cambiar</span>
                  </div>
                  <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleImageUpload} />
                </div>
                <CardTitle className="font-headline">{name}</CardTitle>
                <CardDescription>{user?.email}</CardDescription>
                <div className="mt-4 flex justify-center">
                  <Badge variant={(userData?.role === 'admin' || userData?.role === 'superadmin') ? "default" : "secondary"} className="gap-1 px-3">
                    <ShieldCheck size={12} />
                    {(userData?.role === 'admin' || userData?.role === 'superadmin') ? t.settings.admin : t.settings.client}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase text-muted-foreground font-bold tracking-widest">{t.settings.client_since}</span>
                  <span className="text-sm font-medium">
                    {userData?.createdAt?.toDate ? userData.createdAt.toDate().toLocaleDateString() : 'Dec 2024'}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase text-muted-foreground font-bold tracking-widest">{t.settings.acc_id}</span>
                  <span className="text-xs font-code opacity-50 truncate">{user?.uid}</span>
                </div>
              </CardContent>
            </Card>

            <div className="lg:col-span-2 space-y-8">
              <Card className="glass border-primary/5">
                <CardHeader>
                  <CardTitle className="text-xl font-headline font-bold">{t.settings.profile_details}</CardTitle>
                  <CardDescription>{t.settings.profile_desc}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="full-name">{t.settings.full_name}</Label>
                    <Input 
                      id="full-name" 
                      className="bg-white/5 border-white/10"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">{t.settings.email_read}</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input 
                        id="email" 
                        className="pl-10 bg-white/5 border-white/10 opacity-50" 
                        value={user?.email || ''} 
                        disabled 
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">{t.settings.phone} <span className="text-muted-foreground text-xs">(Obligatorio código de país, ej: +57)</span></Label>
                    <Input 
                      id="phone" 
                      placeholder="+57 300 000 0000" 
                      className="bg-white/5 border-white/10"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                </CardContent>
                <CardFooter className="border-t border-white/5 pt-6 mt-4">
                  <Button className="ml-auto glow-indigo" onClick={handleUpdateProfile} disabled={isSaving}>
                    {isSaving ? <Loader2 className="animate-spin mr-2" /> : <Check size={16} className="mr-2" />}
                    {t.settings.save_profile}
                  </Button>
                </CardFooter>
              </Card>

              <Card className="glass border-primary/5">
                <CardHeader>
                  <div className="flex items-center gap-2 mb-1">
                    <Lock className="text-primary" size={20} />
                    <CardTitle className="text-xl font-headline font-bold">Contraseña y Acceso</CardTitle>
                  </div>
                  <CardDescription>
                    Consulta o cambia tu contraseña de acceso verificando directamente con tu contraseña actual (sin códigos SMS).
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2 pb-6 border-b border-white/10">
                    <Label>Tu Contraseña Actual</Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Key className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          type={isPasswordVisible && revealedPassword ? 'text' : 'password'}
                          value={isPasswordVisible && revealedPassword ? revealedPassword : '••••••••••••'}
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
                        {isPasswordVisible ? 'Ocultar' : 'Ver contraseña'}
                      </Button>
                    </div>
                  </div>

                  <form onSubmit={handleChangePassword} className="space-y-4">
                    <h3 className="text-sm font-semibold">Cambiar Contraseña</h3>
                    <div className="space-y-2">
                      <Label htmlFor="profile-current-password">Contraseña Actual</Label>
                      <div className="relative">
                        <Input
                          id="profile-current-password"
                          type={showCurrentPwd ? 'text' : 'password'}
                          placeholder="Ingresa tu contraseña actual"
                          className="bg-white/5 border-white/10 pr-10"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentPwd((p) => !p)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                          aria-label={showCurrentPwd ? 'Ocultar contraseña' : 'Ver contraseña'}
                        >
                          {showCurrentPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="profile-new-password">Nueva Contraseña</Label>
                        <div className="relative">
                          <Input
                            id="profile-new-password"
                            type={showNewPwd ? 'text' : 'password'}
                            placeholder="Mínimo 6 caracteres"
                            className="bg-white/5 border-white/10 pr-10"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPwd((p) => !p)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                            aria-label={showNewPwd ? 'Ocultar contraseña' : 'Ver contraseña'}
                          >
                            {showNewPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="profile-confirm-password">Confirmar Nueva Contraseña</Label>
                        <div className="relative">
                          <Input
                            id="profile-confirm-password"
                            type={showConfirmPwd ? 'text' : 'password'}
                            placeholder="Repite la nueva contraseña"
                            className="bg-white/5 border-white/10 pr-10"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPwd((p) => !p)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                            aria-label={showConfirmPwd ? 'Ocultar contraseña' : 'Ver contraseña'}
                          >
                            {showConfirmPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end pt-2">
                      <Button type="submit" className="glow-indigo" disabled={isChangingPwd}>
                        {isChangingPwd ? <Loader2 className="animate-spin mr-2" size={16} /> : <Lock size={16} className="mr-2" />}
                        Actualizar Contraseña
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="notifications" className="mt-8">
          {/* Resto de contenidos... */}
        </TabsContent>
      </Tabs>

      <Dialog open={verifyModalOpen} onOpenChange={setVerifyModalOpen}>
        <DialogContent className="glass border-white/10 sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Verificar Identidad</DialogTitle>
            <DialogDescription>
              Ingresa tu contraseña actual para mostrarla en pantalla.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleVerifyToReveal} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="verify-reveal-pwd">Contraseña de tu cuenta</Label>
              <div className="relative">
                <Input
                  id="verify-reveal-pwd"
                  type={showVerifyInput ? 'text' : 'password'}
                  placeholder="Ingresa tu contraseña"
                  value={verifyPasswordInput}
                  onChange={(e) => setVerifyPasswordInput(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowVerifyInput((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showVerifyInput ? 'Ocultar contraseña' : 'Ver contraseña'}
                >
                  {showVerifyInput ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setVerifyModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="glow-indigo" disabled={isVerifyingPwd}>
                {isVerifyingPwd ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
                Verificar y Mostrar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
