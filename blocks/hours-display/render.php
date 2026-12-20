<?php
/**
 * Block Render: denver17/hours-display
 *
 * Pulls live hours from denver17_get_hours_data() (inc/hours-feed.php)
 * and computes open/closed status server-side as a first paint. Public pages
 * are page-cached, so main.js (initHours) re-renders the status, date, range
 * and notice from /wp-json/denver17/v1/hours in the lodge's timezone. The
 * range and notice elements are always output (hidden when empty) so the JS
 * has somewhere to write.
 *
 * Markup is split into two columns (__primary / __secondary) so the card can
 * fill an 800px prose column or a full-bleed row without turning into a tall
 * ribbon of left-aligned text. Below 640px the grid collapses back to the
 * single stacked column the homepage .hours-card uses.
 *
 * Wrapper attributes come from get_block_wrapper_attributes() so the block's
 * `align` support (wide/full) actually lands an alignwide/alignfull class on
 * the outer div — the theme's .page-entry-content rules key off that class.
 *
 * Status modifier classes on the wrapper:
 *   .hours-display--open       currently open
 *   .hours-display--opens-at   open today but not yet
 *   .hours-display--closed     closed today
 *   .hours-display--unknown    feed down, nothing cached
 */
function denver17_render_block_hours_display( $attributes ) {
    $data = denver17_get_hours_data();

    $open_time  = $data['open_time']  ?? '';
    $close_time = $data['close_time'] ?? '';
    $special    = $data['special']    ?? '';
    $display_1  = $data['display_1']  ?? '';
    $display_2  = $data['display_2']  ?? '';
    $degraded   = ! empty( $data['degraded'] );

    // ── Compute status in WP's local timezone (server runs UTC) ──────────────
    $wp_tz     = wp_timezone();
    $now_local = new DateTime( 'now', $wp_tz );
    $now_decimal = (float) $now_local->format( 'G' ) + (float) $now_local->format( 'i' ) / 60;

    $open_decimal = null;
    if ( $open_time ) {
        $parts        = explode( ':', $open_time );
        $open_decimal = (int) $parts[0] + (int) ( $parts[1] ?? 0 ) / 60;
    }

    $is_open_today = $open_decimal !== null;
    $is_open_now   = $is_open_today && $now_decimal >= $open_decimal;

    // Format open time for display (e.g. "17:30" → "5:30 PM")
    $open_fmt  = $open_time ? denver17_normalise_display_time( $open_time ) : '';
    $close_fmt = $close_time ? denver17_normalise_display_time( $close_time ) : 'Close';

    if ( $degraded ) {
        // Unknown is not closed: don't tell someone the lodge is shut.
        $status      = 'unknown';
        $status_text = 'Hours unavailable';
        $range       = '';
    } elseif ( ! $is_open_today ) {
        $status      = 'closed';
        $status_text = 'Closed today';
        $range       = '';
    } elseif ( $is_open_now ) {
        $status      = 'open';
        $status_text = 'We&rsquo;re open';
        // When no fixed close time, "Open until close" is awkward — show open time instead.
        $range = $close_time
            ? 'Open until ' . esc_html( $close_fmt )
            : 'Open at ' . esc_html( $open_fmt );
    } else {
        $status      = 'opens-at';
        $status_text = 'Opens at ' . esc_html( $open_fmt );
        $range       = esc_html( $open_fmt ) . '&ndash;' . esc_html( $close_fmt );
    }

    // ── Today's date label ────────────────────────────────────────────────────
    $date_label = $now_local->format( 'l, F j' );

    // ── Attribute flags ───────────────────────────────────────────────────────
    $show_status     = (bool) ( $attributes['showStatus']    ?? true );
    $show_special    = (bool) ( $attributes['showSpecial']   ?? true );
    $show_base_hours = (bool) ( $attributes['showBaseHours'] ?? true );
    $show_note       = (bool) ( $attributes['showNote']      ?? true );
    $heading         = trim( $attributes['heading'] ?? '' );

    $has_base = $show_base_hours && ( $display_1 || $display_2 );
    $has_side = $has_base || $show_note;

    // get_block_wrapper_attributes() picks up align + anchor from block supports.
    $wrapper = get_block_wrapper_attributes( array(
        'class' => 'hours-display hours-display--' . $status,
    ) );

    ob_start();
    ?>
    <div <?php echo $wrapper; // phpcs:ignore WordPress.Security.EscapeOutput ?>>

        <?php if ( $heading ) : ?>
            <h2 class="hours-display__heading"><?php echo esc_html( $heading ); ?></h2>
        <?php endif; ?>

        <div class="hours-display__grid<?php echo $has_side ? '' : ' hours-display__grid--single'; ?>">

            <div class="hours-display__primary">

                <?php if ( $show_status ) : ?>
                    <div class="hours-display__status-row">
                        <span class="hours-display__dot" aria-hidden="true"></span>
                        <span class="hours-display__status-text"><?php echo $status_text; ?></span>
                    </div>
                <?php endif; ?>

                <div class="hours-display__date"><?php echo esc_html( $date_label ); ?></div>

                <div class="hours-display__range"<?php echo $range ? '' : ' hidden'; ?>><?php echo $range; ?></div>

                <?php if ( $show_special ) : ?>
                    <div class="hours-display__special"<?php echo $special ? '' : ' hidden'; ?>><?php echo esc_html( $special ); ?></div>
                <?php endif; ?>

            </div>

            <?php if ( $has_side ) : ?>
                <div class="hours-display__secondary">

                    <?php if ( $has_base ) : ?>
                        <div class="hours-display__base-hours">
                            <div class="hours-display__base-label">Regular hours</div>
                            <?php if ( $display_1 ) : ?>
                                <div class="hours-display__base-line"><?php echo esc_html( $display_1 ); ?></div>
                            <?php endif; ?>
                            <?php if ( $display_2 ) : ?>
                                <div class="hours-display__base-line"><?php echo esc_html( $display_2 ); ?></div>
                            <?php endif; ?>
                        </div>
                    <?php endif; ?>

                    <?php if ( $show_note ) : ?>
                        <p class="hours-display__note">Hours subject to change for special events.</p>
                        <p class="hours-display__note">Closing time is at bartender&rsquo;s discretion.</p>
                    <?php endif; ?>

                </div>
            <?php endif; ?>

        </div>

    </div>
    <?php
    return ob_get_clean();
}
