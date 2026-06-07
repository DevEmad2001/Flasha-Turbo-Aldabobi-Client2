import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { loginUser } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LogIn, User, Lock, Eye, EyeOff, Loader2 } from "lucide-react";
import { LanguageToggle } from "@/components/LanguageToggle";
import { ThemeToggle } from "@/components/ThemeToggle";
import flashaLogo from "@/assets/flasha-icon.svg";
import { toast } from "sonner";

const Login = () => {
  const { t, isRTL } = useLanguage();
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Get the redirect path from location state or default to /
  const from = location.state?.from?.pathname || "/";

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    
    try {
      const userData = await loginUser(username, password);
      login(userData);
      toast.success(t("تم تسجيل الدخول بنجاح", "Logged in successfully"));
      navigate(from, { replace: true });
    } catch (error: any) {
      toast.error(t("فشل تسجيل الدخول", "Login failed") + ": " + (error.message || "Unknown error"));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div 
      className="relative flex min-h-dvh w-full max-w-full items-center justify-center bg-gradient-to-br from-background via-background to-primary/5 p-3 sm:p-4 overflow-hidden"
      dir={isRTL ? "rtl" : "ltr"}
    >
      {/* Animated background particles */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-primary/10 rounded-full blur-3xl animate-pulse-soft" />
        <div className="absolute -bottom-40 -left-40 w-80 h-80 bg-accent/10 rounded-full blur-3xl animate-pulse-soft animation-delay-200" />
        <div className="absolute top-1/3 -left-20 w-40 h-40 bg-primary/5 rounded-full blur-2xl animate-float" />
        <div className="absolute bottom-1/4 -right-16 w-32 h-32 bg-accent/5 rounded-full blur-2xl animate-float animation-delay-200" />
      </div>

      {/* Theme and Language toggles */}
      <div className="absolute top-4 left-4 flex gap-2 z-20">
        <ThemeToggle />
        <LanguageToggle />
      </div>

      <Card className="w-full max-w-md glass-card animate-scale-in relative z-10">
        <CardHeader className="text-center space-y-4">
          <div className="relative mb-6">
            <div className="relative inline-flex flex-col items-center group">
            {/* Outer Glow */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-48 h-48 bg-gradient-to-r from-primary via-accent to-primary bg-[length:200%_auto] animate-gradient blur-[50px] opacity-40" />
            </div>
            {/* Pulsing Ring Effect */}
            <div className="absolute -inset-2 rounded-full bg-gradient-to-r from-primary via-yellow-400 to-accent opacity-30 blur-lg animate-pulse" />
            <div className="absolute -inset-4 rounded-full bg-gradient-to-r from-primary/20 via-accent/20 to-primary/20 animate-spin-slow" />
            
            {/* Logo Image */}
            <img 
              src={flashaLogo}
              alt="FLASHA" 
              className="relative z-10 h-28 w-28 object-contain drop-shadow-[0_0_30px_rgba(33,150,243,0.5)] animate-float transition-transform duration-500 hover:scale-110"
            />

            {/* FLASHA Text */}
            <div className="relative z-10 flex flex-col items-center mt-3">
              <span className="text-3xl font-black tracking-[8px] bg-gradient-to-b from-white via-slate-200 to-slate-400 bg-clip-text text-transparent drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]">
                FLASHA
              </span>
              <span className="text-xs font-medium text-muted-foreground tracking-[4px] uppercase mt-0.5">
                FOR SOFTWARE PROJECT
              </span>
            </div>
            
            {/* Sparkle Dots */}
            <span className="absolute -top-2 -right-4 w-3 h-3 bg-yellow-400 rounded-full animate-ping" />
            <span className="absolute -bottom-1 -left-3 w-2 h-2 bg-primary rounded-full animate-ping animation-delay-200" />
            <span className="absolute top-1/2 -right-6 w-2 h-2 bg-accent rounded-full animate-ping animation-delay-100" />
          </div>
          </div>
          <CardTitle className="text-2xl font-bold gradient-text animate-fade-in-up" style={{ animationDelay: "0.1s" }}>
            {t("تسجيل الدخول", "Login")}
          </CardTitle>
          <CardDescription className="text-muted-foreground animate-fade-in-up" style={{ animationDelay: "0.15s" }}>
            {t("أدخل بياناتك للوصول إلى حسابك", "Enter your credentials to access your account")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-6 animate-fade-in-up" style={{ animationDelay: "0.2s" }}>
            <div className="space-y-2">
              <Label htmlFor="username" className="flex items-center gap-2">
                <User size={16} className="text-primary" />
                {t("اسم المستخدم", "Username")}
              </Label>
              <Input
                id="username"
                type="text"
                placeholder={t("أدخل اسم المستخدم", "Enter your username")}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input-modern transition-shadow duration-300 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.15)]"
                required
                disabled={isLoading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="flex items-center gap-2">
                <Lock size={16} className="text-primary" />
                {t("كلمة المرور", "Password")}
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder={t("أدخل كلمة المرور", "Enter your password")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-modern transition-shadow duration-300 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.15)]"
                  required
                  disabled={isLoading}
                />
                <div
                  role="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className={`absolute top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer ${isRTL ? "left-3" : "right-3"}`}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </div>
              </div>
            </div>

            <Button type="submit" className="w-full btn-primary group relative overflow-hidden" disabled={isLoading}>
              <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
              {isLoading ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <>
                  <LogIn size={18} className="transition-transform group-hover:scale-110" />
                  <span className={isRTL ? "mr-2" : "ml-2"}>
                    {t("دخول", "Login")}
                  </span>
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default Login;
