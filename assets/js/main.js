/**
 * Denver Elks Lodge #17 — Main JS
 * Loaded in footer via wp_enqueue_script (no defer needed).
 */

( function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Hours (homepage card + denver17/hours-display block)
  //
  // Pages are served from SpinupWP's page cache, so the hours baked into the
  // HTML (window.denver17Hours, and the block's server render) are only as
  // fresh as the cached copy. This module treats them as a first paint and
  // then asks /wp-json/denver17/v1/hours, which bypasses the page cache, for
  // today's real hours. "Today" and "now" are always the lodge's (Denver)
  // date and time, never the visitor's clock.
  //
  // window.denver17Hours shape:
  //   open_time  '17:30' | ''   24h; empty string = closed today
  //   close_time '23:00' | ''   24h; empty string = no fixed close time
  //   special    string          notice text, or empty
  //   display_1  string          base hours line 1
  //   display_2  string          base hours line 2, or empty to hide
  //   degraded   '1' | ''        the feed is down and there is no cached copy
  //   stale      '1' | ''        served from the last known-good sheet copy
  //   date       'Y-m-d'         the lodge date this data was rendered for
  //   tz         'America/Denver'
  //   rest       REST URL for /denver17/v1/hours
  //
  // Dev preview: add ?hours=open, ?hours=opens_at, ?hours=closed or
  // ?hours=degraded to the URL to force a state without waiting for the clock.
  // ---------------------------------------------------------------------------

  var DAY_NAMES   = [ 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday' ];
  var MONTH_NAMES = [ 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ];
  var MONTH_LONG  = [ 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December' ];

  /**
   * Parse a "HH:MM" (24h) string to decimal hours.
   * Returns null if the string is empty or unparseable.
   */
  function parseTime24( str ) {
    if ( ! str ) return null;
    var parts = str.split( ':' );
    if ( parts.length !== 2 ) return null;
    var h = parseInt( parts[ 0 ], 10 );
    var m = parseInt( parts[ 1 ], 10 );
    if ( isNaN( h ) || isNaN( m ) ) return null;
    return h + m / 60;
  }

  /**
   * Format a "HH:MM" (24h) string to "h:mm AM/PM" for display.
   * Returns empty string on bad input.
   */
  function formatTime12( str ) {
    if ( ! str ) return '';
    var parts = str.split( ':' );
    var h = parseInt( parts[ 0 ], 10 );
    var m = parseInt( parts[ 1 ], 10 );
    if ( isNaN( h ) || isNaN( m ) ) return '';
    var ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    var mStr = m > 0 ? ':' + ( m < 10 ? '0' + m : m ) : '';
    return h + mStr + '\u202f' + ampm; // narrow no-break space before AM/PM
  }

  function pad2( n ) {
    return ( n < 10 ? '0' : '' ) + n;
  }

  /**
   * The lodge's current date and time, whatever timezone the visitor is in.
   * Falls back to the device clock only if Intl can't do timezones.
   */
  function lodgeNow( tz ) {
    var d = new Date();
    try {
      var parts = {};
      new Intl.DateTimeFormat( 'en-US', {
        timeZone: tz,
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
      } ).formatToParts( d ).forEach( function ( p ) {
        parts[ p.type ] = p.value;
      } );
      var y   = parseInt( parts.year, 10 );
      var mo  = parseInt( parts.month, 10 );
      var day = parseInt( parts.day, 10 );
      var hr  = parseInt( parts.hour, 10 ) % 24;
      var min = parseInt( parts.minute, 10 );
      if ( isNaN( y ) || isNaN( mo ) || isNaN( day ) || isNaN( hr ) || isNaN( min ) ) {
        throw new Error( 'bad parts' );
      }
      return {
        ymd:     y + '-' + pad2( mo ) + '-' + pad2( day ),
        month:   mo - 1,
        day:     day,
        dow:     new Date( Date.UTC( y, mo - 1, day ) ).getUTCDay(),
        decimal: hr + min / 60
      };
    } catch ( e ) {
      return {
        ymd:     d.getFullYear() + '-' + pad2( d.getMonth() + 1 ) + '-' + pad2( d.getDate() ),
        month:   d.getMonth(),
        day:     d.getDate(),
        dow:     d.getDay(),
        decimal: d.getHours() + d.getMinutes() / 60
      };
    }
  }

  /**
   * Status for a day's data at a moment in time.
   * status: 'unknown' (no data yet), 'degraded', 'closed', 'open', 'opens-at'
   */
  function hoursState( h, now ) {
    if ( ! h ) {
      return { status: 'unknown', text: 'Hours', range: '' };
    }
    if ( h.degraded ) {
      return { status: 'degraded', text: 'Hours unavailable', range: '' };
    }

    var openDecimal = parseTime24( h.open_time );
    if ( openDecimal === null ) {
      return { status: 'closed', text: 'Closed today', range: '' };
    }

    var openFmt  = formatTime12( h.open_time );
    var closeFmt = h.close_time ? formatTime12( h.close_time ) : 'Close';

    if ( now.decimal >= openDecimal ) {
      // With no fixed close time "Open until Close" is awkward; show the open time.
      return {
        status: 'open',
        text:   'We\u2019re open',
        range:  h.close_time ? 'Open until ' + closeFmt : 'Open at ' + openFmt
      };
    }
    return {
      status: 'opens-at',
      text:   'Opens at ' + openFmt,
      range:  openFmt + '\u2013' + closeFmt
    };
  }

  function applyPreview( h ) {
    var preview = new URLSearchParams( window.location.search ).get( 'hours' );
    var base    = h || {};
    if ( preview === 'open' )     return Object.assign( {}, base, { open_time: '00:00', degraded: '' } );
    if ( preview === 'opens_at' ) return Object.assign( {}, base, { open_time: '23:59', degraded: '' } );
    if ( preview === 'closed' )   return Object.assign( {}, base, { open_time: '', degraded: '' } );
    if ( preview === 'degraded' ) return Object.assign( {}, base, { degraded: '1' } );
    return h;
  }

  /** Homepage card (template-parts/home/hours-card.php). */
  function renderHomeCard( h, now, base ) {
    var row = document.getElementById( 'hoursStatusRow' );
    if ( ! row ) return;

    var statusEl  = document.getElementById( 'hoursStatus' );
    var dateEl    = document.getElementById( 'hoursDate' );
    var rangeEl   = document.getElementById( 'hoursRange' );
    var specialEl = document.getElementById( 'hoursSpecial' );
    var baseEl    = document.getElementById( 'hoursBase' );
    var base2El   = document.getElementById( 'hoursBase2' );
    var s         = hoursState( h, now );

    dateEl.textContent = DAY_NAMES[ now.dow ] + ', ' + MONTH_NAMES[ now.month ] + '\u00a0' + now.day;

    row.classList.remove( 'is-open', 'is-opens-at', 'is-closed' );
    if ( s.status === 'open' || s.status === 'opens-at' || s.status === 'closed' ) {
      row.classList.add( 'is-' + s.status );
    }
    statusEl.textContent = s.text;

    rangeEl.textContent = s.range || '\u00a0';
    rangeEl.hidden      = ! s.range && s.status !== 'unknown';

    if ( specialEl ) {
      var special = ( h && ! h.degraded && h.special ) || '';
      specialEl.textContent = special;
      specialEl.hidden      = ! special;
    }

    if ( baseEl ) {
      baseEl.textContent = s.status === 'degraded'
        ? 'Please call the lodge for today\u2019s hours.'
        : ( base.display_1 || '' );
    }
    if ( base2El ) {
      var line2 = s.status === 'degraded' ? '' : ( base.display_2 || '' );
      base2El.textContent = line2;
      base2El.hidden      = ! line2;
    }
  }

  /** denver17/hours-display blocks (blocks/hours-display/render.php). */
  function renderBlocks( h, now ) {
    var blocks = document.querySelectorAll( '.hours-display' );
    if ( ! blocks.length ) return;

    var s = hoursState( h, now );
    // No answer yet: keep the server render rather than blanking it.
    if ( s.status === 'unknown' ) return;

    var cls = s.status === 'degraded' ? 'unknown' : s.status;

    blocks.forEach( function ( el ) {
      el.classList.remove( 'hours-display--open', 'hours-display--opens-at', 'hours-display--closed', 'hours-display--unknown' );
      el.classList.add( 'hours-display--' + cls );

      var statusEl  = el.querySelector( '.hours-display__status-text' );
      var dateEl    = el.querySelector( '.hours-display__date' );
      var rangeEl   = el.querySelector( '.hours-display__range' );
      var specialEl = el.querySelector( '.hours-display__special' );

      if ( statusEl ) statusEl.textContent = s.text;
      if ( dateEl )   dateEl.textContent   = DAY_NAMES[ now.dow ] + ', ' + MONTH_LONG[ now.month ] + ' ' + now.day;
      if ( rangeEl ) {
        rangeEl.textContent = s.range;
        rangeEl.hidden      = ! s.range;
      }
      if ( specialEl ) {
        var special = ( ! h.degraded && h.special ) || '';
        specialEl.textContent = special;
        specialEl.hidden      = ! special;
      }
    } );
  }

  function initHours() {
    var hasCard   = !! document.getElementById( 'hoursStatusRow' );
    var hasBlocks = !! document.querySelector( '.hours-display' );
    if ( ! hasCard && ! hasBlocks ) return;

    var base = ( typeof window.denver17Hours !== 'undefined' && window.denver17Hours ) || {};
    var tz   = base.tz || 'America/Denver';

    // There is deliberately no hardcoded schedule fallback. This card used to
    // fall back to Tue-Sat 5:30PM defaults and showed plausible but wrong
    // hours for weeks while the sheet fetch was silently failing. If we don't
    // have real data for today we say so: someone reads this before driving over.
    var now     = lodgeNow( tz );
    var day     = ( base.date && base.date === now.ymd ) ? base : null; // only trust today's render
    var dayYmd  = day ? now.ymd : null;
    var loading = false;

    function paint() {
      now = lodgeNow( tz );
      var h = applyPreview( day );
      renderHomeCard( h, now, base );
      renderBlocks( h, now );
    }

    function refresh() {
      if ( loading || ! base.rest || ! window.fetch ) {
        if ( ! day && ! loading ) {
          // No way to get today's hours: show the honest unknown state.
          day    = { degraded: '1' };
          dayYmd = now.ymd;
          paint();
        }
        return;
      }
      loading = true;
      var ymd = lodgeNow( tz ).ymd;
      var url = base.rest + ( base.rest.indexOf( '?' ) === -1 ? '?' : '&' ) + 'date=' + ymd;

      fetch( url, { cache: 'no-store', credentials: 'same-origin' } )
        .then( function ( r ) {
          if ( ! r.ok ) throw new Error( 'HTTP ' + r.status );
          return r.json();
        } )
        .then( function ( data ) {
          var d = data && data[ ymd ];
          if ( ! d ) throw new Error( 'no entry for ' + ymd );
          day = {
            open_time:  d.open_time || '',
            close_time: d.close_time || '',
            special:    d.special || '',
            degraded:   d.degraded ? '1' : ''
          };
          dayYmd = ymd;
        } )
        .catch( function ( err ) {
          if ( window.console ) console.warn( 'denver17 hours: live refresh failed', err );
          // Keep today's server render if we had one; otherwise admit we don't know.
          if ( dayYmd !== ymd ) {
            day    = { degraded: '1' };
            dayYmd = ymd;
          }
        } )
        .then( function () {
          loading = false;
          paint();
        } );
    }

    paint();
    refresh();

    // Re-evaluate every minute so "Opens at" turns into "We're open" on time,
    // and fetch again once the lodge's date rolls over.
    setInterval( function () {
      if ( lodgeNow( tz ).ymd !== dayYmd ) {
        refresh();
      } else {
        paint();
      }
    }, 60 * 1000 );

    // A tab left open overnight, or a phone unlocked hours later.
    document.addEventListener( 'visibilitychange', function () {
      if ( document.visibilityState === 'visible' ) refresh();
    } );
  }

  // ---------------------------------------------------------------------------
  // Mobile Nav Drawer
  // ---------------------------------------------------------------------------

  function initMobileMenu() {
    var hamburger = document.getElementById( 'navHamburgerBtn' );
    var closeBtn  = document.getElementById( 'mobileMenuClose' );
    var menu      = document.getElementById( 'mobileMenu' );
    var backdrop  = document.getElementById( 'mobileMenuBackdrop' );

    if ( ! hamburger || ! menu || ! backdrop ) return;

    function openMenu() {
      menu.classList.add( 'is-open' );
      backdrop.classList.add( 'is-open' );
      document.body.classList.add( 'menu-open' );
      hamburger.setAttribute( 'aria-expanded', 'true' );
    }

    function closeMenu() {
      menu.classList.remove( 'is-open' );
      backdrop.classList.remove( 'is-open' );
      document.body.classList.remove( 'menu-open' );
      hamburger.setAttribute( 'aria-expanded', 'false' );
    }

    hamburger.addEventListener( 'click', openMenu );
    closeBtn.addEventListener( 'click', closeMenu );
    backdrop.addEventListener( 'click', closeMenu );

    document.addEventListener( 'keydown', function ( e ) {
      if ( e.key === 'Escape' && menu.classList.contains( 'is-open' ) ) {
        closeMenu();
        hamburger.focus();
      }
    } );
  }

  // ---------------------------------------------------------------------------
  // Mobile Accordion Toggles
  // ---------------------------------------------------------------------------

  function initMobileAccordions() {
    var triggers = document.querySelectorAll( '.m-acc-trigger' );

    triggers.forEach( function ( trigger ) {
      trigger.addEventListener( 'click', function () {
        var acc      = this.closest( '.m-acc' );
        var isOpen   = acc.classList.contains( 'is-open' );
        var expanded = isOpen ? 'false' : 'true';

        acc.classList.toggle( 'is-open' );
        this.setAttribute( 'aria-expanded', expanded );
      } );
    } );
  }

  // ---------------------------------------------------------------------------
  // Upcoming Events Carousel
  //
  // The homepage events row (template-parts/events/upcoming-list.php) lays the
  // cards out in a horizontal scroll-snap track. This only powers the prev/next
  // arrow buttons and shows/hides them based on scroll position — the track is
  // fully usable by swipe/trackpad without JS. Arrows stay hidden when every
  // card already fits, so a short list looks like a plain row, not a carousel.
  // ---------------------------------------------------------------------------

  function initEventCarousels() {
    var carousels = document.querySelectorAll( '[data-eb-carousel]' );

    carousels.forEach( function ( carousel ) {
      var track = carousel.querySelector( '[data-eb-track]' );
      var prev  = carousel.querySelector( '[data-eb-prev]' );
      var next  = carousel.querySelector( '[data-eb-next]' );

      if ( ! track ) return;

      // Scroll by one card + gap, falling back to ~80% of the visible width.
      function step() {
        var card = track.querySelector( '.ev-card' );
        if ( card ) {
          var gap = parseFloat( getComputedStyle( track ).columnGap ) || 22;
          return card.getBoundingClientRect().width + gap;
        }
        return track.clientWidth * 0.8;
      }

      function update() {
        // 1px fudge absorbs sub-pixel rounding at the far end.
        var maxScroll    = track.scrollWidth - track.clientWidth - 1;
        var overflowing  = maxScroll > 0;
        if ( prev ) prev.hidden = ! overflowing || track.scrollLeft <= 0;
        if ( next ) next.hidden = ! overflowing || track.scrollLeft >= maxScroll;
      }

      if ( prev ) {
        prev.addEventListener( 'click', function () {
          track.scrollBy( { left: -step(), behavior: 'smooth' } );
        } );
      }
      if ( next ) {
        next.addEventListener( 'click', function () {
          track.scrollBy( { left: step(), behavior: 'smooth' } );
        } );
      }

      track.addEventListener( 'scroll', update, { passive: true } );
      window.addEventListener( 'resize', update );

      // Late-loading feature images can change scrollWidth after first paint.
      track.querySelectorAll( 'img' ).forEach( function ( img ) {
        if ( ! img.complete ) img.addEventListener( 'load', update );
      } );

      update();
    } );
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  initHours();
  initMobileMenu();
  initMobileAccordions();
  initEventCarousels();

} )();
