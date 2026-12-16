import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LayoutComponent } from './components/layout/layout.component';
import { AuthService } from './services/auth.service';
import { FriendsService } from './services/friends.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, LayoutComponent],
  template: `
    <app-layout>
      <router-outlet />
    </app-layout>
  `,
  styles: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
  private authService = inject(AuthService);
  private friendsService = inject(FriendsService);

  constructor() {
    if (this.authService.isAuthenticated()) {
      this.authService.loadUserInfo();
      // Keep a hub connection open so friends see you online and invites arrive on any page.
      this.friendsService.start();
    }
  }
}
