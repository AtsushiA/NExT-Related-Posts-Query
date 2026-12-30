<?php

namespace NextRelatedPostsQuery\Tests\Integration;

use WP_REST_Request;
use WP_UnitTestCase;

/**
 * セキュリティ修正の回帰テスト.
 */
class SecurityTest extends WP_UnitTestCase {

	/**
	 * 非公開の投稿タイプ名.
	 *
	 * @var string
	 */
	const PRIVATE_POST_TYPE = 'nrpq_private';

	public function set_up(): void {
		parent::set_up();
		register_post_type(
			self::PRIVATE_POST_TYPE,
			array(
				'public'       => false,
				'show_in_rest' => false,
				'taxonomies'   => array( 'category' ),
			)
		);
		register_taxonomy_for_object_type( 'category', self::PRIVATE_POST_TYPE );
	}

	public function tear_down(): void {
		unregister_post_type( self::PRIVATE_POST_TYPE );
		parent::tear_down();
	}

	/**
	 * 関連投稿 API を呼ぶ.
	 *
	 * @param int   $post_id 関連元の投稿 ID.
	 * @param array $params  追加のパラメーター.
	 * @return array 返された投稿 ID.
	 */
	private function request_related_ids( $post_id, $params = array() ) {
		$request = new WP_REST_Request( 'GET', '/next-related-posts-query/v1/related/' . $post_id );
		foreach ( $params as $key => $value ) {
			$request->set_param( $key, $value );
		}
		$response = rest_get_server()->dispatch( $request );
		$this->assertSame( 200, $response->get_status() );
		return wp_list_pluck( $response->get_data(), 'id' );
	}

	public function test_rest_does_not_return_posts_of_non_viewable_post_type(): void {
		$category  = self::factory()->category->create();
		$source_id = self::factory()->post->create( array( 'post_category' => array( $category ) ) );
		$secret_id = self::factory()->post->create(
			array(
				'post_type'   => self::PRIVATE_POST_TYPE,
				'post_status' => 'publish',
			)
		);
		wp_set_post_categories( $secret_id, array( $category ) );

		wp_set_current_user( self::factory()->user->create( array( 'role' => 'contributor' ) ) );

		$ids = $this->request_related_ids( $source_id, array( 'post_type' => self::PRIVATE_POST_TYPE ) );

		$this->assertNotContains( $secret_id, $ids );
	}

	public function test_rest_returns_nothing_for_unreadable_source_post(): void {
		$category = self::factory()->category->create();
		$author   = self::factory()->user->create( array( 'role' => 'author' ) );
		$draft_id = self::factory()->post->create(
			array(
				'post_status'   => 'draft',
				'post_author'   => $author,
				'post_category' => array( $category ),
			)
		);
		self::factory()->post->create( array( 'post_category' => array( $category ) ) );

		wp_set_current_user( self::factory()->user->create( array( 'role' => 'contributor' ) ) );

		$this->assertSame( array(), $this->request_related_ids( $draft_id ) );
	}

	public function test_rest_still_returns_related_posts_for_readable_source_post(): void {
		$category   = self::factory()->category->create();
		$source_id  = self::factory()->post->create( array( 'post_category' => array( $category ) ) );
		$related_id = self::factory()->post->create( array( 'post_category' => array( $category ) ) );

		wp_set_current_user( self::factory()->user->create( array( 'role' => 'contributor' ) ) );

		$this->assertContains( $related_id, $this->request_related_ids( $source_id ) );
	}
}
