import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { FooterComponent } from '../footer/footer.component';
import { GameInvitesComponent } from '../game-invites/game-invites.component';
import { HeaderComponent } from '../header/header.component';
import { NotificationsComponent } from '../notifications/notifications.component';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { SpinnerComponent } from '../spinner/spinner.component';

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [
    CommonModule,
    HeaderComponent,
    FooterComponent,
    SidebarComponent,
    SpinnerComponent,
    NotificationsComponent,
    GameInvitesComponent,
  ],
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayoutComponent {
  private router = inject(Router);

  /**
   * True when the active route sets `data: { fullBleed: true }` (e.g. the game room).
   * The layout then locks to the visible viewport height (100dvh) with no footer or
   * container padding, so the page itself never scrolls and only inner panels do.
   */
  readonly fullBleed = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.isFullBleedRoute(this.router.routerState.snapshot.root)),
    ),
    { initialValue: false },
  );

  private isFullBleedRoute(route: ActivatedRouteSnapshot): boolean {
    let current = route;
    while (current.firstChild) {
      current = current.firstChild;
    }
    return current.data['fullBleed'] === true;
  }
}
