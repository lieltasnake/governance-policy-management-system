import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { LayoutDashboard, FileText, Users, Shield, TrendingUp, Clock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const stats = [
  { name: 'Active Policies', value: '24', icon: FileText, color: 'text-primary-600 bg-primary-100' },
  { name: 'Pending Reviews', value: '7', icon: Clock, color: 'text-warning-600 bg-warning-100' },
  { name: 'Total Users', value: '156', icon: Users, color: 'text-success-600 bg-success-100' },
  { name: 'Compliance Rate', value: '94%', icon: TrendingUp, color: 'text-primary-600 bg-primary-100' },
];

const recentActivity = [
  { id: 1, action: 'Policy updated', target: 'Data Retention Policy', time: '2 hours ago', user: 'John Doe' },
  { id: 2, action: 'Review completed', target: 'Access Control Policy', time: '4 hours ago', user: 'Jane Smith' },
  { id: 3, action: 'New policy created', target: 'Incident Response Plan', time: '1 day ago', user: 'Admin User' },
  { id: 4, action: 'User added', target: 'Policy Reviewers group', time: '2 days ago', user: 'System' },
];

export function DashboardPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-6 animate-in">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">Dashboard</h1>
          <p className="text-neutral-500 mt-1">
            Welcome back, {user?.fullName ?? 'User'}. Here's an overview of your system.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="primary">
            <Shield className="h-3 w-3 mr-1" aria-hidden="true" />
            {user?.roles.join(', ')}
          </Badge>
        </div>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.name} className="hover:shadow-card-hover transition-shadow">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-neutral-500">{stat.name}</p>
                  <p className="text-3xl font-bold text-neutral-900 mt-1">{stat.value}</p>
                </div>
                <div className={`p-3 rounded-lg ${stat.color}`}>
                  <stat.icon className="h-6 w-6" aria-hidden="true" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Recent activity */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
          <CardDescription>Latest actions across the system</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {recentActivity.map((activity) => (
              <div
                key={activity.id}
                className="flex items-center gap-4 p-4 bg-neutral-50/50 rounded-lg hover:bg-neutral-50 transition-colors"
              >
                <div className="h-10 w-10 rounded-lg bg-primary-100 flex items-center justify-center">
                  <FileText className="h-5 w-5 text-primary-600" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-neutral-900">{activity.action}</p>
                  <p className="text-sm text-neutral-500">{activity.target}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-neutral-500">{activity.time}</p>
                  <p className="text-xs text-neutral-400">by {activity.user}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Quick actions */}
      <Card>
        <CardHeader>
          <CardTitle>Quick Actions</CardTitle>
          <CardDescription>Common tasks and navigation</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <a href="/policies" className="p-4 border border-neutral-200 rounded-lg hover:border-primary-300 hover:bg-primary-50 transition-colors text-center">
              <FileText className="h-8 w-8 mx-auto text-primary-600 mb-2" aria-hidden="true" />
              <p className="font-medium text-neutral-900">View Policies</p>
              <p className="text-sm text-neutral-500 mt-1">Browse and manage policies</p>
            </a>
            <a href="/policies/create" className="p-4 border border-neutral-200 rounded-lg hover:border-primary-300 hover:bg-primary-50 transition-colors text-center">
              <Shield className="h-8 w-8 mx-auto text-primary-600 mb-2" aria-hidden="true" />
              <p className="font-medium text-neutral-900">Create Policy</p>
              <p className="text-sm text-neutral-500 mt-1">Draft a new policy</p>
            </a>
            <a href="/users" className="p-4 border border-neutral-200 rounded-lg hover:border-primary-300 hover:bg-primary-50 transition-colors text-center">
              <Users className="h-8 w-8 mx-auto text-primary-600 mb-2" aria-hidden="true" />
              <p className="font-medium text-neutral-900">Manage Users</p>
              <p className="text-sm text-neutral-500 mt-1">View and edit user accounts</p>
            </a>
            <a href="/settings" className="p-4 border border-neutral-200 rounded-lg hover:border-primary-300 hover:bg-primary-50 transition-colors text-center">
              <LayoutDashboard className="h-8 w-8 mx-auto text-primary-600 mb-2" aria-hidden="true" />
              <p className="font-medium text-neutral-900">Settings</p>
              <p className="text-sm text-neutral-500 mt-1">System configuration</p>
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}