"use client"

import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowRightLeft, ShieldCheck, AlertTriangle, Loader2, CheckCircle2, Search, User, CreditCard, Sparkles, RefreshCw, Building, Lock, PlusCircle, Eye, EyeOff } from 'lucide-react';
import { useExternalBanks, addCustomExternalBank, isBankAdminRole } from '@/lib/external-banks';
import { useUser, useFirestore, useDoc } from '@/firebase';
import { doc, collection, query, where, getDocs, writeBatch, increment, updateDoc } from 'firebase/firestore';
import { getAuth, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/context';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Fingerprint } from 'lucide-react';
import { decryptLocalData } from '@/lib/webauthn';

export default function TransfersPage() {
  const { user } = useUser();
  const db = useFirestore();
  const { t } = useI18n();
  const userRef = useMemo(() => (user ? doc(db, 'users', user.uid) : null), [db, user]);
  const { data: userData } = useDoc(userRef);
  
  const checkingBalance = Number(userData?.checkingBalance ?? userData?.balance ?? 0);
  const savingsBalance = Number(userData?.savingsBalance ?? 0);

  // Transfer Type State
  const [activeTransferType, setActiveTransferType] = useState<'zelle' | 'external'>('zelle');

  // External Bank State
  const [externalBank, setExternalBank] = useState('');
  const [externalAccountName, setExternalAccountName] = useState('');
  const [externalAccountNumber, setExternalAccountNumber] = useState('');
  const { banksByCountry } = useExternalBanks(db);
  const canManageBanks = isBankAdminRole(userData?.role);
  const [addBankModalOpen, setAddBankModalOpen] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newBankCountry, setNewBankCountry] = useState('');
  const [isSavingBank, setIsSavingBank] = useState(false);

  const handleQuickAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim() || !newBankCountry.trim()) return;
    setIsSavingBank(true);
    try {
      await addCustomExternalBank(db, {
        name: newBankName,
        country: newBankCountry,
        createdBy: user?.email || user?.uid || 'admin',
      });
      setExternalBank(newBankName.trim());
      setNewBankName('');
      setNewBankCountry('');
      setAddBankModalOpen(false);
      toast({
        title: 'Banco agregado',
        description: 'El nuevo banco ya está disponible en la lista.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: t.common.error,
        description: err.message || 'No se pudo guardar el banco.',
      });
    } finally {
      setIsSavingBank(false);
    }
  };
  
  // Zelle State
  const [searchQuery, setSearchQuery] = useState('');
  const [recipientUser, setRecipientUser] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [aiCategory, setAiCategory] = useState('Transfer');
  const [isProcessing, setIsProcessing] = useState(false);
  const [fraudResult, setFraudResult] = useState<any>(null);
  const [step, setStep] = useState(1);
  const [sourceAccount, setSourceAccount] = useState<'checking' | 'savings'>('checking');
  
  // Auth Verification State (Password / Biometrics instead of SMS/Email OTP)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [isAuthVerifying, setIsAuthVerifying] = useState(false);
  const [useOtpFallback, setUseOtpFallback] = useState(false);
  const [hasBiometrics, setHasBiometrics] = useState(false);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      setHasBiometrics(!!localStorage.getItem('AeonBank_BioAuth'));
    }
  }, []);

  // Internal Transfer State
  const [internalAmount, setInternalAmount] = useState('');
  const [internalSource, setInternalSource] = useState<'checking' | 'savings'>('checking');
  const [internalDest, setInternalDest] = useState<'checking' | 'savings'>('savings');
  const [internalProcessing, setInternalProcessing] = useState(false);

  const availableBalance = sourceAccount === 'checking' ? checkingBalance : savingsBalance;
  const internalAvailable = internalSource === 'checking' ? checkingBalance : savingsBalance;

  const findRecipient = async () => {
    if (!searchQuery) return;
    setIsProcessing(true);
    try {
      const cleanQuery = searchQuery.trim().toLowerCase();
      const searchVal = cleanQuery.includes("@") ? cleanQuery : cleanQuery.replace(/\s+/g, '');
      let foundUser: any = null;

      if (cleanQuery.includes("@")) {
        const q = query(collection(db, 'users'), where('email', '==', cleanQuery));
        const snap = await getDocs(q);
        if (!snap.empty) {
          foundUser = snap.docs[0].data();
          foundUser.uid = snap.docs[0].id;
        }
      } else {
        // Assume it's a card number OR an account number.
        const allUsersSnap = await getDocs(collection(db, 'users'));
        for (const uDoc of allUsersSnap.docs) {
           const data = uDoc.data();
           
           // Check if it's an account number match
           if (data.accountNumber === searchVal) {
              foundUser = data;
              foundUser.uid = uDoc.id;
              break;
           }

           // Check if it's a virtual card match
           try {
             const cardsSnap = await getDocs(collection(db, 'users', uDoc.id, 'virtualCards'));
             const matchingCard = cardsSnap.docs.find(c => c.data().cardNumber === searchVal);
             if (matchingCard) {
                foundUser = data;
                foundUser.uid = uDoc.id;
                break;
             }
           } catch (e) {
             // Ignore permission errors for virtualCards subcollection
           }
        }
        
        if (!foundUser) {
          toast({ variant: "destructive", title: t.common.error, description: "No se encontró el destinatario con esa cuenta, tarjeta o correo." });
          setIsProcessing(false);
          return;
        }
      }

      if (!foundUser) throw new Error("Not found");

      if (foundUser.uid === user?.uid) {
        toast({ 
          variant: "destructive", 
          title: t.common.error, 
          description: t.transfers.search_err_self 
        });
      } else {
        setRecipientUser({ uid: foundUser.uid, fullName: foundUser.fullName });
        setStep(2);
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: t.common.error,
        description: t.transfers.search_err_not_found
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExternalTransferInit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) {
      toast({ variant: "destructive", title: t.common.error, description: t.transfers.err_amount_req });
      return;
    }
    if (parseFloat(amount) > availableBalance) {
      toast({ variant: "destructive", title: t.common.error, description: t.transfers.err_insufficient });
      return;
    }
    if (!externalBank || !externalAccountName || !externalAccountNumber) {
      toast({ variant: "destructive", title: t.common.error, description: "Todos los campos del banco son obligatorios." });
      return;
    }

    setActiveTransferType('external');
    setIsProcessing(true);
    setTimeout(() => {
        setFraudResult({ isSuspicious: false, alertLevel: 'Low', reason: 'Validación de transferencia externa completada.' });
        setStep(3);
        setIsProcessing(false);
    }, 800);
  };

  const handleTransferInit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActiveTransferType('zelle');
    if (!amount || parseFloat(amount) <= 0) {
      toast({ variant: "destructive", title: t.common.error, description: t.transfers.err_amount_req });
      return;
    }

    if (parseFloat(amount) > availableBalance) {
      toast({ variant: "destructive", title: t.common.error, description: t.transfers.err_insufficient });
      return;
    }

    setIsProcessing(true);
    // Mock fraud verification
    setTimeout(() => {
        setFraudResult({ isSuspicious: false, alertLevel: 'Low', reason: 'Verified' });
        setStep(3);
        setIsProcessing(false);
    }, 800);
  };

  const confirmTransfer = async () => {
    setUseOtpFallback(false);
    setAuthPassword('');
    setShowAuthPassword(false);
    setAuthModalOpen(true);
  };

  const handleVerifyAndTransfer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !userData) return;
    if (activeTransferType === 'zelle' && !recipientUser) return;
    
    setIsAuthVerifying(true);

    try {
      // 1. Verificación (Biométrica o Contraseña de la cuenta)
      const storedBio = localStorage.getItem('AeonBank_BioAuth');
      if (storedBio && window.PublicKeyCredential && !useOtpFallback) {
        // Intentar huella
        const bioData = JSON.parse(storedBio);
        const credential = await navigator.credentials.get({
          publicKey: {
            challenge: new Uint8Array(32),
            allowCredentials: [{
              id: Uint8Array.from(atob(bioData.id), c => c.charCodeAt(0)),
              type: 'public-key'
            }],
            timeout: 60000,
            userVerification: 'required'
          }
        });
        if (!credential) throw new Error("Verificación biométrica cancelada");
      } else {
        if (!authPassword) {
          throw new Error("Debes ingresar tu contraseña para confirmar.");
        }
        const auth = getAuth();
        if (auth.currentUser && user?.email) {
          try {
            const credential = EmailAuthProvider.credential(user.email, authPassword);
            await reauthenticateWithCredential(auth.currentUser, credential);
          } catch {
            throw new Error("La contraseña ingresada es incorrecta.");
          }
        } else {
          throw new Error("Usuario no autenticado");
        }
      }

      setAuthModalOpen(false);
      setIsProcessing(true);

      // Verify pending transactions to freeze if >= 3
      const pendingQuery = query(
        collection(db, 'users', user.uid, 'transactions'), 
        where('status', '==', 'pending'),
        where('network', '==', 'EXTERNAL')
      );
      const pendingSnap = await getDocs(pendingQuery);
      
      let willFreeze = false;
      if (pendingSnap.size >= 2) {
         willFreeze = true; // This one makes it 3
      }

      // 2. Lógica Anti-Fraude
      const numAmount = parseFloat(amount);
      const isExternal = activeTransferType === 'external';
      const isHighAmount = activeTransferType === 'zelle' && numAmount >= 1000;
      const finalStatus = isExternal ? 'failed' : (isHighAmount ? 'pending' : 'Completed');
      
      const batch = writeBatch(db);
      
      const senderRef = doc(db, 'users', user.uid);
      const senderTxRef = doc(collection(db, 'users', user.uid, 'transactions'));
      const recipientRef = activeTransferType === 'zelle' ? doc(db, 'users', recipientUser.uid) : null;
      const recipientTxRef = activeTransferType === 'zelle' ? doc(collection(db, 'users', recipientUser.uid, 'transactions')) : null;
      
      if (willFreeze) {
        batch.update(senderRef, { status: 'frozen' });
      }

      const senderField = sourceAccount === 'checking' ? 'checkingBalance' : 'savingsBalance';
      const destField = 'checkingBalance';

      // Al emisor solo se le resta el dinero si la transferencia no es fallida
      if (finalStatus !== 'failed') {
        batch.update(senderRef, { [senderField]: increment(-numAmount) });
      }
      
      // Al receptor solo se le suma si NO es fraude y es zelle
      if (!isHighAmount && recipientRef) {
        batch.update(recipientRef, { [destField]: increment(numAmount) });
      }

      const merchantName = activeTransferType === 'external' 
         ? `Transferencia a ${externalBank} - ${externalAccountName}` 
         : `Transferencia a ${recipientUser.fullName}`;

      const txFlagReason = activeTransferType === 'external' 
         ? "Revisión de transferencia externa" 
         : "High amount transfer";

      // Transacción Emisor
      batch.set(senderTxRef, {
        userId: user.uid,
        merchant: merchantName,
        amount: numAmount,
        category: aiCategory || "Transfer",
        status: finalStatus,
        flagged: isHighAmount,
        flagReason: isHighAmount ? txFlagReason : null,
        date: new Date().toISOString(),
        type: "expense",
        reference: reference || "",
        recipientId: recipientUser?.uid || null,
        account: sourceAccount,
        network: activeTransferType === 'external' ? "EXTERNAL" : "AEON_INTERNAL"
      });

      // Transacción Receptor (solo para Zelle)
      if (recipientRef && recipientTxRef) {
        batch.set(recipientTxRef, {
          userId: recipientUser.uid,
          merchant: `Transferencia de ${userData.fullName}`,
          amount: numAmount,
          category: "Income",
          status: finalStatus,
          flagged: isHighAmount,
          date: new Date().toISOString(),
          type: "income",
          reference: reference || "",
          senderId: user.uid,
          account: "checking",
          network: "AEON_INTERNAL"
        });
      }

      await batch.commit();

      // Send emails
      const transferDate = new Date().toISOString();
      const transferData = {
        amount: numAmount,
        senderName: userData.fullName,
        receiverName: activeTransferType === 'external' ? externalAccountName : (recipientUser?.fullName || 'Desconocido'),
        date: transferDate,
        reference: reference || 'N/A'
      };

      if (isExternal) {
        toast({ 
          variant: "destructive",
          title: "Transferencia Rechazada",
          description: "Tu transferencia fue rechazada. Por favor, comunícate con tu Asesor."
        });
        
        // Notify sender that it is rejected
        fetch('/api/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: { email: userData.email, name: userData.fullName },
            type: 'held',
            data: transferData
          })
        }).catch(err => console.error("Error sending rejected email:", err));
      } else if (isHighAmount) {
        toast({ 
          variant: "destructive",
          title: "Transacción Retenida",
          description: "La transferencia supera el límite automático de $1,000. Ha sido enviada a revisión de seguridad."
        });
        
        // Notify sender that it is held
        fetch('/api/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: { email: userData.email, name: userData.fullName },
            type: 'held',
            data: transferData
          })
        }).catch(err => console.error("Error sending held email:", err));
      } else {
        toast({ title: t.transfers.success_title });
        
        // Notify sender (Receipt)
        fetch('/api/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: { email: userData.email, name: userData.fullName },
            type: 'receipt',
            data: transferData
          })
        }).catch(err => console.error("Error sending receipt email:", err));

        // Notify recipient (Received) - only for Zelle
        if (activeTransferType === 'zelle') {
          fetch('/api/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: { email: recipientUser.email, name: recipientUser.fullName },
              type: 'received',
              data: transferData
            })
          }).catch(err => console.error("Error sending received email:", err));
        }
      }

      if (willFreeze) {
        toast({ 
          variant: "destructive",
          title: "Cuenta Bloqueada",
          description: "Has superado el límite de operaciones en revisión. Tu cuenta ha sido bloqueada por seguridad."
        });
      }

      setStep(4);
    } catch (error: any) {
      toast({ 
        variant: "destructive", 
        title: "Fallo de Seguridad", 
        description: error.message || "No se pudo verificar la identidad."
      });
      if (hasBiometrics && !useOtpFallback) {
        setUseOtpFallback(true);
      }
    } finally {
      setIsAuthVerifying(false);
      setIsProcessing(false);
    }
  };

  const handleInternalTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (internalSource === internalDest) {
        toast({ variant: "destructive", title: t.common.error, description: "Debe seleccionar cuentas diferentes." });
        return;
    }
    const num = parseFloat(internalAmount);
    if (!num || num <= 0) {
        toast({ variant: "destructive", title: t.common.error, description: t.transfers.err_amount_req });
        return;
    }
    if (num > internalAvailable) {
        toast({ variant: "destructive", title: t.common.error, description: t.transfers.err_insufficient });
        return;
    }

    setInternalProcessing(true);
    try {
        const batch = writeBatch(db);
        const userRefDoc = doc(db, 'users', user.uid);
        
        const sourceField = internalSource === 'checking' ? 'checkingBalance' : 'savingsBalance';
        const destField = internalDest === 'checking' ? 'checkingBalance' : 'savingsBalance';
        
        batch.update(userRefDoc, { 
            [sourceField]: increment(-num),
            [destField]: increment(num)
        });

        // Registrar Expense
        const txOutRef = doc(collection(db, 'users', user.uid, 'transactions'));
        batch.set(txOutRef, {
            userId: user.uid,
            merchant: `Traspaso a ${internalDest === 'checking' ? 'Cheques' : 'Ahorros'}`,
            amount: num,
            category: "Transfer",
            status: "Completed",
            date: new Date().toISOString(),
            type: "expense",
            reference: "Transferencia entre mis cuentas",
            account: internalSource,
            network: "INTERNAL"
        });

        // Registrar Income
        const txInRef = doc(collection(db, 'users', user.uid, 'transactions'));
        batch.set(txInRef, {
            userId: user.uid,
            merchant: `Traspaso desde ${internalSource === 'checking' ? 'Cheques' : 'Ahorros'}`,
            amount: num,
            category: "Transfer",
            status: "Completed",
            date: new Date().toISOString(),
            type: "income",
            reference: "Transferencia entre mis cuentas",
            account: internalDest,
            network: "INTERNAL"
        });

        await batch.commit();
        toast({ title: t.common.success, description: "Transferencia interna completada." });
        setInternalAmount('');
    } catch (e: any) {
        toast({ variant: "destructive", title: t.common.error, description: e.message });
    } finally {
        setInternalProcessing(false);
    }
  };

  if (userData?.status === 'frozen') {
    return (
      <div className="max-w-2xl mx-auto mt-20 p-8 animate-in fade-in slide-in-from-bottom-4">
        <Card className="border-red-500 bg-red-500/10 text-center">
          <CardHeader>
            <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
              <Lock className="text-red-500" size={40} />
            </div>
            <CardTitle className="text-2xl text-red-500">Cuenta Congelada</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              Tu cuenta ha sido bloqueada temporalmente por seguridad debido a múltiples intentos de transferencia bajo revisión. 
              Por favor, contacta con soporte o espera a que un administrador revise tu caso.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="text-center space-y-2">
        <h1 className="text-3xl font-headline font-bold">{t.transfers.title}</h1>
        <p className="text-muted-foreground">{t.transfers.subtitle}</p>
      </div>

      <Tabs defaultValue="zelle" className="w-full">
        <TabsList className="grid w-full grid-cols-3 mb-8 bg-black/20">
          <TabsTrigger value="zelle">Zelle</TabsTrigger>
          <TabsTrigger value="external">Otros Bancos</TabsTrigger>
          <TabsTrigger value="internal">Propias</TabsTrigger>
        </TabsList>
        
        <TabsContent value="zelle">
            {step === 1 && (
              <Card className="glass border-primary/10">
                <CardHeader>
                  <CardTitle className="text-xl flex items-center gap-2">
                    <Search className="text-primary" size={20} />
                    {t.transfers.search_title}
                  </CardTitle>
                  <CardDescription>{t.transfers.search_desc}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="search">{t.transfers.search_label}</Label>
                    <div className="relative">
                      <CreditCard className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input 
                        id="search" 
                        placeholder={t.transfers.search_ph} 
                        className="pl-10"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && findRecipient()}
                      />
                    </div>
                  </div>
                </CardContent>
                <CardFooter>
                  <Button className="w-full glow-indigo" onClick={findRecipient} disabled={isProcessing || !searchQuery}>
                    {isProcessing ? <Loader2 className="animate-spin mr-2" /> : t.transfers.search_btn}
                  </Button>
                </CardFooter>
              </Card>
            )}

            {step === 2 && (
              <Card className="glass border-primary/10 animate-in slide-in-from-right-4">
                <CardHeader>
                  <div className="flex items-center gap-4 mb-2">
                    <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                      <User className="text-primary" size={24} />
                    </div>
                    <div>
                      <CardTitle className="text-lg">{recipientUser?.fullName}</CardTitle>
                      <CardDescription className="flex items-center gap-2">
                        <ShieldCheck size={12} className="text-emerald-400" />
                        {t.transfers.trusted_network}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <form onSubmit={handleTransferInit}>
                  <CardContent className="space-y-6">
                    <div className="space-y-2">
                      <Label>Desde mi cuenta</Label>
                      <Select value={sourceAccount} onValueChange={(val: 'checking' | 'savings') => setSourceAccount(val)}>
                        <SelectTrigger className="bg-background/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="glass">
                          <SelectItem value="checking">Cheques (Disponible: ${checkingBalance.toLocaleString()})</SelectItem>
                          <SelectItem value="savings">Ahorros (Disponible: ${savingsBalance.toLocaleString()})</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="amount">{t.transfers.amount_label}</Label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-muted-foreground">$</span>
                        <Input 
                          id="amount" 
                          type="number" 
                          className="pl-7 text-xl font-headline" 
                          placeholder="0.00" 
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="reference">{t.transfers.ref_label}</Label>
                      <Textarea 
                        id="reference" 
                        placeholder={t.transfers.ref_ph} 
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </div>
                  </CardContent>
                  <CardFooter className="flex gap-4">
                    <Button variant="outline" type="button" className="flex-1" onClick={() => setStep(1)}>{t.common.back}</Button>
                    <Button type="submit" className="flex-1 glow-indigo" disabled={isProcessing}>
                      {isProcessing ? <Loader2 className="animate-spin mr-2" /> : t.transfers.review_btn}
                    </Button>
                  </CardFooter>
                </form>
              </Card>
            )}

            {step === 3 && (
              <div className="space-y-6 animate-in zoom-in-95 duration-500">
                <Card className={cn(
                  "border-2",
                  fraudResult?.isSuspicious ? "border-amber-500 bg-amber-500/5" : "border-emerald-500 bg-emerald-500/5"
                )}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2">
                        {fraudResult?.isSuspicious ? <AlertTriangle className="text-amber-500" /> : <ShieldCheck className="text-emerald-500" />}
                        {t.transfers.validation_title}
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-sm leading-relaxed">{fraudResult?.reason || "Operación verificada dentro de los parámetros de Bank of Americans."}</p>
                    <div className="bg-background/50 p-6 rounded-xl space-y-3 border border-white/5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Destinatario:</span>
                        <span className="font-bold">{recipientUser?.fullName}</span>
                      </div>
                      <div className="flex justify-between items-center pt-2 border-t border-white/5">
                        <span className="text-muted-foreground text-xs">{t.transfers.net_amount}</span>
                        <span className="font-headline font-bold text-2xl text-accent">${parseFloat(amount).toFixed(2)}</span>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter className="flex gap-4">
                    <Button variant="outline" className="flex-1" onClick={() => setStep(2)}>{t.common.edit}</Button>
                    <Button 
                      className={cn("flex-1", fraudResult?.isSuspicious ? "bg-amber-500 hover:bg-amber-600" : "glow-indigo")} 
                      onClick={confirmTransfer}
                      disabled={isProcessing}
                    >
                      {isProcessing ? <Loader2 className="animate-spin mr-2" /> : t.transfers.confirm_btn}
                    </Button>
                  </CardFooter>
                </Card>
              </div>
            )}

            {step === 4 && (
              <Card className="text-center p-12 animate-in zoom-in-95 duration-700">
                <CardContent className="space-y-6">
                  {activeTransferType === 'external' ? (
                     <>
                        <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto">
                          <AlertTriangle className="text-red-500" size={40} />
                        </div>
                        <div className="space-y-2">
                          <h2 className="text-2xl font-headline font-bold text-red-500">Transferencia Rechazada</h2>
                          <p className="text-muted-foreground">
                            Tu transferencia por ${parseFloat(amount).toFixed(2)} a {externalBank} fue rechazada. Comunícate con tu Asesor.
                          </p>
                        </div>
                     </>
                  ) : (
                     <>
                        <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto">
                          <CheckCircle2 className="text-emerald-500" size={40} />
                        </div>
                        <div className="space-y-2">
                          <h2 className="text-2xl font-headline font-bold">{t.transfers.success_title}</h2>
                          <p className="text-muted-foreground">
                            Se han enviado ${parseFloat(amount).toFixed(2)} a {recipientUser?.fullName}. {t.transfers.success_desc}
                          </p>
                        </div>
                     </>
                  )}
                  <Button className="w-full glow-indigo" onClick={() => {
                    setStep(1);
                    setAmount('');
                    setSearchQuery('');
                    setRecipientUser(null);
                    setReference('');
                    setAiCategory('Transfer');
                    setExternalBank('');
                    setExternalAccountName('');
                    setExternalAccountNumber('');
                  }}>
                    {t.transfers.another_transfer}
                  </Button>
                </CardContent>
              </Card>
            )}
        </TabsContent>

        <TabsContent value="external">
           {step === 1 && (
              <Card className="glass border-primary/10 animate-in slide-in-from-right-4">
                <CardHeader>
                  <CardTitle className="text-xl flex items-center gap-2">
                    <Building className="text-primary" size={20} />
                    Transferencia a Banco Externo
                  </CardTitle>
                  <CardDescription>Envía fondos a cuentas de otras instituciones bancarias reales.</CardDescription>
                </CardHeader>
                <form onSubmit={handleExternalTransferInit}>
                  <CardContent className="space-y-6">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label>Banco Destino</Label>
                        {canManageBanks && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setAddBankModalOpen(true)}
                            className="h-7 px-2 text-xs text-primary hover:text-primary/80 gap-1"
                          >
                            <PlusCircle size={14} />
                            Agregar banco
                          </Button>
                        )}
                      </div>
                      <Select value={externalBank} onValueChange={setExternalBank} required>
                        <SelectTrigger className="bg-background/50">
                          <SelectValue placeholder="Selecciona el banco" />
                        </SelectTrigger>
                        <SelectContent className="glass max-h-72">
                          {Object.entries(banksByCountry).map(([country, banks]) => (
                            <SelectGroup key={country}>
                              <SelectLabel className="text-xs uppercase tracking-wider text-muted-foreground">
                                {country}
                              </SelectLabel>
                              {banks.map((bank) => (
                                <SelectItem key={bank.id} value={bank.value}>
                                  {bank.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          ))}
                          <SelectGroup>
                            <SelectLabel className="text-xs uppercase tracking-wider text-muted-foreground">
                              Otros
                            </SelectLabel>
                            <SelectItem value="Otro">Otro Banco</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                    
                    <div className="space-y-2">
                      <Label>Nombre del Titular</Label>
                      <Input 
                        placeholder="Nombre completo" 
                        value={externalAccountName}
                        onChange={(e) => setExternalAccountName(e.target.value)}
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Número de Cuenta / Routing</Label>
                      <Input 
                        placeholder="0000000000" 
                        value={externalAccountNumber}
                        onChange={(e) => setExternalAccountNumber(e.target.value)}
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Desde mi cuenta</Label>
                      <Select value={sourceAccount} onValueChange={(val: 'checking' | 'savings') => setSourceAccount(val)}>
                        <SelectTrigger className="bg-background/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="glass">
                          <SelectItem value="checking">Cheques (Disponible: ${checkingBalance.toLocaleString()})</SelectItem>
                          <SelectItem value="savings">Ahorros (Disponible: ${savingsBalance.toLocaleString()})</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="ext-amount">{t.transfers.amount_label}</Label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-muted-foreground">$</span>
                        <Input 
                          id="ext-amount" 
                          type="number" 
                          className="pl-7 text-xl font-headline" 
                          placeholder="0.00" 
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="ext-reference">{t.transfers.ref_label}</Label>
                      <Textarea 
                        id="ext-reference" 
                        placeholder={t.transfers.ref_ph} 
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </div>
                  </CardContent>
                  <CardFooter>
                    <Button type="submit" className="w-full glow-indigo" disabled={isProcessing}>
                      {isProcessing ? <Loader2 className="animate-spin mr-2" /> : t.transfers.review_btn}
                    </Button>
                  </CardFooter>
                </form>
              </Card>
           )}

           {step === 3 && (
              <div className="space-y-6 animate-in zoom-in-95 duration-500">
                <Card className="border-2 border-amber-500 bg-amber-500/5">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-amber-500">
                      <AlertTriangle />
                      Revisión Requerida
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-sm leading-relaxed">Las transferencias a otras instituciones financieras requieren aprobación manual por nuestro departamento de prevención de fraudes.</p>
                    <div className="bg-background/50 p-6 rounded-xl space-y-3 border border-white/5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Destinatario:</span>
                        <span className="font-bold">{externalAccountName}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Banco:</span>
                        <span className="font-bold">{externalBank}</span>
                      </div>
                      <div className="flex justify-between items-center pt-2 border-t border-white/5">
                        <span className="text-muted-foreground text-xs">{t.transfers.net_amount}</span>
                        <span className="font-headline font-bold text-2xl text-accent">${parseFloat(amount).toFixed(2)}</span>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter className="flex gap-4">
                    <Button variant="outline" className="flex-1" onClick={() => setStep(1)}>{t.common.edit}</Button>
                    <Button 
                      className="flex-1 bg-amber-500 hover:bg-amber-600 text-white" 
                      onClick={confirmTransfer}
                      disabled={isProcessing}
                    >
                      {isProcessing ? <Loader2 className="animate-spin mr-2" /> : t.transfers.confirm_btn}
                    </Button>
                  </CardFooter>
                </Card>
              </div>
            )}

            {step === 4 && (
              <Card className="text-center p-12 animate-in zoom-in-95 duration-700">
                <CardContent className="space-y-6">
                  <div className="w-20 h-20 bg-amber-500/10 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle2 className="text-amber-500" size={40} />
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-2xl font-headline font-bold text-amber-500">Transferencia en Proceso</h2>
                    <p className="text-muted-foreground">
                      Tu transferencia de ${parseFloat(amount).toFixed(2)} a {externalAccountName} ha sido recibida y será revisada en las próximas horas laborables.
                    </p>
                  </div>
                  <Button className="w-full glow-indigo" onClick={() => {
                    setStep(1);
                    setAmount('');
                    setSearchQuery('');
                    setRecipientUser(null);
                    setReference('');
                    setAiCategory('Transfer');
                    setExternalBank('');
                    setExternalAccountName('');
                    setExternalAccountNumber('');
                  }}>
                    {t.transfers.another_transfer}
                  </Button>
                </CardContent>
              </Card>
            )}
        </TabsContent>

        <TabsContent value="internal">
           <Card className="glass border-primary/10">
             <CardHeader>
               <CardTitle className="text-xl flex items-center gap-2">
                 <RefreshCw className="text-primary" size={20} />
                 Traspaso Interno
               </CardTitle>
               <CardDescription>Transfiere dinero entre tus propias cuentas.</CardDescription>
             </CardHeader>
             <form onSubmit={handleInternalTransfer}>
               <CardContent className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Cuenta Origen</Label>
                        <Select value={internalSource} onValueChange={(val: 'checking' | 'savings') => setInternalSource(val)}>
                          <SelectTrigger className="bg-background/50">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="glass">
                            <SelectItem value="checking">Cheques (${checkingBalance.toLocaleString()})</SelectItem>
                            <SelectItem value="savings">Ahorros (${savingsBalance.toLocaleString()})</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Cuenta Destino</Label>
                        <Select value={internalDest} onValueChange={(val: 'checking' | 'savings') => setInternalDest(val)}>
                          <SelectTrigger className="bg-background/50">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="glass">
                            <SelectItem value="checking">Cheques (${checkingBalance.toLocaleString()})</SelectItem>
                            <SelectItem value="savings">Ahorros (${savingsBalance.toLocaleString()})</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="internalAmount">Monto a Transferir</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-muted-foreground">$</span>
                      <Input 
                        id="internalAmount" 
                        type="number" 
                        className="pl-7 text-xl font-headline" 
                        placeholder="0.00" 
                        value={internalAmount}
                        onChange={(e) => setInternalAmount(e.target.value)}
                        required
                      />
                    </div>
                  </div>
               </CardContent>
               <CardFooter>
                 <Button type="submit" className="w-full glow-indigo" disabled={internalProcessing || (internalSource === internalDest) || !internalAmount}>
                   {internalProcessing ? <Loader2 className="animate-spin mr-2" /> : "Transferir Ahora"}
                 </Button>
               </CardFooter>
             </form>
           </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={authModalOpen} onOpenChange={setAuthModalOpen}>
        <DialogContent className="glass border-white/10 sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Verificación de Seguridad</DialogTitle>
            <DialogDescription>
              Para autorizar esta transacción, necesitamos verificar tu identidad.
            </DialogDescription>
          </DialogHeader>
          
          {hasBiometrics && !useOtpFallback ? (
            <div className="flex flex-col items-center justify-center space-y-4 py-6">
              <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-600 mb-2">
                <Fingerprint size={32} />
              </div>
              <p className="text-center text-sm text-slate-600">
                Tu cuenta tiene la biometría activada. Usa tu huella para aprobar esta transferencia.
              </p>
              <Button 
                onClick={() => handleVerifyAndTransfer()} 
                disabled={isAuthVerifying} 
                className="w-full glow-indigo mt-4 gap-2"
              >
                {isAuthVerifying ? <Loader2 className="animate-spin" /> : <Fingerprint />}
                Autorizar con Huella
              </Button>
              <button 
                type="button" 
                onClick={() => setUseOtpFallback(true)}
                className="text-sm text-slate-500 hover:text-[#012169] underline mt-4"
              >
                Usar contraseña de mi cuenta
              </button>
            </div>
          ) : (
            <form onSubmit={handleVerifyAndTransfer} className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="transfer-verify-password">Contraseña de tu cuenta</Label>
                <div className="relative">
                  <Input
                    id="transfer-verify-password"
                    type={showAuthPassword ? 'text' : 'password'}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Ingresa tu contraseña"
                    className="pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowAuthPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={showAuthPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  >
                    {showAuthPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground text-center pt-2">
                  Por seguridad, confirma la operación ingresando la contraseña de tu cuenta.
                </p>
              </div>

              {hasBiometrics && (
                <div className="flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setUseOtpFallback(false)}
                    className="text-xs gap-1.5"
                  >
                    <Fingerprint size={14} />
                    Usar huella biométrica
                  </Button>
                </div>
              )}

              <DialogFooter className="mt-4">
                <Button type="button" variant="outline" onClick={() => setAuthModalOpen(false)}>Cancelar</Button>
                <Button type="submit" className="glow-indigo" disabled={isAuthVerifying}>
                  {isAuthVerifying ? <Loader2 className="animate-spin mr-2" /> : <ShieldCheck className="mr-2" />}
                  Verificar y Enviar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {canManageBanks && (
        <Dialog open={addBankModalOpen} onOpenChange={setAddBankModalOpen}>
          <DialogContent className="glass border-white/10 sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Building className="text-primary" size={18} />
                Agregar Banco Externo
              </DialogTitle>
              <DialogDescription>
                Añade manualmente una institución bancaria para que esté disponible para todos los clientes.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleQuickAddBank} className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="quick-bank-country">País / Región</Label>
                <Input
                  id="quick-bank-country"
                  placeholder="Ej. Venezuela, Costa Rica, España, Brasil..."
                  value={newBankCountry}
                  onChange={(e) => setNewBankCountry(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="quick-bank-name">Nombre del Banco</Label>
                <Input
                  id="quick-bank-name"
                  placeholder="Ej. Banco Mercantil"
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  required
                />
              </div>
              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setAddBankModalOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" className="glow-indigo" disabled={isSavingBank}>
                  {isSavingBank ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
                  Guardar Banco
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
