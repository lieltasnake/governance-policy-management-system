import { Card, CardHeader, CardContent } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';
import { User, Mail, Shield, Key } from 'lucide-react';

export function ProfilePage() {
  const { user } = useAuth();

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-in">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">Profile</h1>
        <p className="text-neutral-500 mt-1">Manage your account settings and preferences</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 rounded-full bg-primary-100 flex items-center justify-center">
              <User className="h-8 w-8 text-primary-600" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-neutral-900">{user?.fullName}</h2>
              <p className="text-neutral-500">{user?.email}</p>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Full Name</label>
              <div className="flex items-center gap-2">
                <User className="h-5 w-5 text-neutral-400" aria-hidden="true" />
                <span className="text-neutral-900">{user?.fullName}</span>
              </div>
            </div>
            <div>
              <label className="label">Email</label>
              <div className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-neutral-400" aria-hidden="true" />
                <span className="text-neutral-900">{user?.email}</span>
              </div>
            </div>
            <div>
              <label className="label">Roles</label>
              <div className="flex flex-wrap gap-2">
                {user?.roles.map((role: string) => (
                  <Badge key={role} variant="primary">
                    <Shield className="h-3 w-3 mr-1" aria-hidden="true" />
                    {role}
                  </Badge>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Status</label>
              <Badge variant={user?.mustChangePassword ? 'warning' : 'success'}>
                {user?.mustChangePassword ? 'Password Change Required' : 'Active'}
              </Badge>
            </div>
          </div>

          <div className="border-t border-neutral-200 pt-6">
            <h3 className="text-lg font-medium text-neutral-900 mb-4">Permissions</h3>
            <div className="flex flex-wrap gap-2">
              {(user?.permissions ?? []).slice(0, 20).map((permission: string) => (
                <Badge key={permission} variant="neutral" className="text-xs">
                  <Key className="h-3 w-3 mr-1" aria-hidden="true" />
                  {permission}
                </Badge>
              ))}
              {(user?.permissions ?? []).length > 20 && (
                <Badge variant="neutral">
                  +{(user?.permissions ?? []).length - 20} more
                </Badge>
              )}
            </div>
          </div>

          <div className="border-t border-neutral-200 pt-6">
            <Button variant="secondary" onClick={() => window.location.href = '/change-password'}>
              <Key className="h-4 w-4" aria-hidden="true" />
              Change Password
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}