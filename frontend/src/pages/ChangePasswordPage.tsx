import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, CheckCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Alert } from '../components/ui/Alert';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '../components/ui/Card';

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(12, 'Password must be at least 12 characters').max(128, 'Password must not exceed 128 characters'),
  confirmPassword: z.string().min(1, 'Please confirm your new password'),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

type ChangePasswordForm = z.infer<typeof changePasswordSchema>;

export function ChangePasswordPage() {
  const { changePassword, user } = useAuth();
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
    clearErrors,
    watch,
  } = useForm<ChangePasswordForm>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const newPassword = watch('newPassword');

  const getPasswordStrength = (password: string) => {
    let strength = 0;
    if (password.length >= 12) strength++;
    if (/[A-Z]/.test(password)) strength++;
    if (/[a-z]/.test(password)) strength++;
    if (/[0-9]/.test(password)) strength++;
    if (/[^A-Za-z0-9]/.test(password)) strength++;
    return strength;
  };

  const strength = getPasswordStrength(newPassword);
  const strengthLabels = ['Very Weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const strengthColors = ['bg-error-500', 'bg-error-500', 'bg-warning-500', 'bg-primary-500', 'bg-success-500'];

  const onSubmit = async (data: ChangePasswordForm) => {
    setSubmitError(null);
    setSubmitSuccess(false);
    clearErrors();
    setIsSubmitting(true);

    try {
      await changePassword(data.currentPassword, data.newPassword);
      setSubmitSuccess(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Password change failed. Please try again.';
      setSubmitError(message);
      if (message.includes('Current password')) {
        setError('currentPassword', { type: 'manual', message });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submitSuccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 py-12">
        <div className="w-full max-w-md animate-in text-center">
          <div className="mx-auto w-16 h-16 rounded-full bg-success-100 flex items-center justify-center mb-6">
            <CheckCircle className="h-8 w-8 text-success-600" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-neutral-900 mb-2">Password Changed Successfully</h1>
          <p className="text-neutral-500 mb-8">
            Your password has been updated. Please sign in with your new password.
          </p>
          <Button variant="primary" size="lg" onClick={() => window.location.href = '/login'}>
            Go to Login
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 py-12">
      <div className="w-full max-w-md animate-in">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-neutral-900">GPMS</h1>
          <p className="mt-2 text-neutral-500">Governance Policy Management System</p>
        </div>

        <Card elevated>
          <CardHeader className="text-center pb-2">
            <CardTitle>{user?.mustChangePassword ? 'Required Password Change' : 'Change Password'}</CardTitle>
            <CardDescription>
              {user?.mustChangePassword
                ? 'You must change your password before accessing the system.'
                : 'Enter your current password and choose a new one.'}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            {submitError && (
              <Alert
                variant="error"
                message={submitError}
                onDismiss={() => setSubmitError(null)}
              />
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
              <Input
                label="Current Password"
                type={showCurrentPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your current password"
                error={errors.currentPassword?.message}
                {...register('currentPassword')}
                disabled={isSubmitting}
              >
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute right-3 top-[38px] text-neutral-400 hover:text-neutral-600 transition-colors"
                  aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showCurrentPassword}
                  disabled={isSubmitting}
                >
                  {showCurrentPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </Input>

              <Input
                label="New Password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Enter new password (min 12 characters)"
                error={errors.newPassword?.message}
                helperText={
                  newPassword && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-neutral-200 rounded-full overflow-hidden">
                          <div
                            className="h-full transition-all duration-300"
                            style={{
                              width: `${(strength / 5) * 100}%`,
                            }}
                          >
                            <div className="h-full rounded-full" style={{ backgroundColor: strengthColors[strength - 1] || 'transparent' }} />
                          </div>
                        </div>
                        <span className="text-xs font-medium text-neutral-600">
                          {strength > 0 ? strengthLabels[strength - 1] : ''}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500">
                        Must be at least 12 characters with upper, lower, number, and special character
                      </p>
                    </div>
                  )
                }
                {...register('newPassword')}
                disabled={isSubmitting}
              >
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-3 top-[38px] text-neutral-400 hover:text-neutral-600 transition-colors"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showNewPassword}
                  disabled={isSubmitting}
                >
                  {showNewPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </Input>

              <Input
                label="Confirm New Password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Confirm your new password"
                error={errors.confirmPassword?.message}
                {...register('confirmPassword')}
                disabled={isSubmitting}
              >
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-[38px] text-neutral-400 hover:text-neutral-600 transition-colors"
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showConfirmPassword}
                  disabled={isSubmitting}
                >
                  {showConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </Input>

              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={isSubmitting}
                size="lg"
              >
                {user?.mustChangePassword ? 'Update Password & Continue' : 'Change Password'}
              </Button>
            </form>
          </CardContent>

          <CardFooter className="flex flex-col items-center gap-2">
            <p className="text-sm text-neutral-500">
              Need help? Contact your system administrator.
            </p>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}