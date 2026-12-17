import { test, expect } from '@wordpress/e2e-test-utils-playwright';

const BLOCK = 'next/related-posts-query';
const POST_DATE = '2020-01-15T10:00:00';

test.describe( '編集画面のプレビュー', () => {
	let sourcePostId: number;

	test.beforeAll( async ( { requestUtils } ) => {
		// 同じカテゴリー（未分類）の投稿を、関連元1件と関連投稿2件ぶん用意する
		await requestUtils.deleteAllPosts();
		for ( const title of [ '関連投稿A', '関連投稿B' ] ) {
			await requestUtils.createPost( {
				title,
				status: 'publish',
				date: POST_DATE,
			} );
		}
		const sourcePost = await requestUtils.createPost( {
			title: '関連元の投稿',
			status: 'publish',
			date: POST_DATE,
		} );
		sourcePostId = sourcePost.id;
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await requestUtils.deleteAllPosts();
	} );

	test( '投稿の編集画面では、関連投稿が投稿日とともに並ぶ', async ( {
		admin,
		editor,
	} ) => {
		await admin.editPost( sourcePostId );
		// 本文の読み込み前にブロックを挿入すると消えるため、表示を待つ
		await expect(
			editor.canvas.locator( '.editor-post-title' )
		).toBeVisible();
		await editor.insertBlock( { name: BLOCK } );

		const block = editor.canvas.locator( `[data-type="${ BLOCK }"]` );
		const titles = block.locator( '.wp-block-post-title:visible' );

		// 編集中の投稿自身は含まれず、関連投稿の2件だけが表示される
		await expect( titles ).toHaveCount( 2 );
		await expect( titles.filter( { hasText: '関連投稿A' } ) ).toHaveCount(
			1
		);
		await expect( titles.filter( { hasText: '関連投稿B' } ) ).toHaveCount(
			1
		);

		// 挿入した日時ではなく、投稿日が表示される
		const dates = block.locator( '.wp-block-post-date time:visible' );
		await expect( dates ).toHaveCount( 2 );
		for ( const date of await dates.all() ) {
			await expect( date ).toHaveAttribute( 'datetime', /^2020-01-15/ );
		}
	} );

	test( '関連投稿が無い場合は、案内とサンプルの投稿が表示される', async ( {
		admin,
		editor,
	} ) => {
		await admin.editPost( sourcePostId );
		await expect(
			editor.canvas.locator( '.editor-post-title' )
		).toBeVisible();

		// タグの無い投稿でタグだけを条件にし、該当なしの状態を作る
		await editor.insertBlock( {
			name: BLOCK,
			attributes: { taxonomies: [ 'post_tag' ] },
		} );

		const block = editor.canvas.locator( `[data-type="${ BLOCK }"]` );
		await expect( block ).toContainText( 'No related posts found.' );

		// 編集中の投稿自身はサンプルに含まれない
		const titles = block.locator( '.wp-block-post-title:visible' );
		await expect( titles ).toHaveCount( 2 );
		await expect( block ).not.toContainText( '関連元の投稿' );
	} );

	test( 'サイトエディターでは、件数の設定どおりにサンプルの投稿が並ぶ', async ( {
		admin,
		editor,
		page,
		requestUtils,
	} ) => {
		// 有効なテーマの「個別投稿」テンプレートを開く
		const templates = await requestUtils.rest<
			{ id: string; slug: string }[]
		>( { path: '/wp/v2/templates' } );
		const singleTemplate = templates.find(
			( { slug } ) => slug === 'single'
		);
		expect( singleTemplate ).toBeDefined();
		await admin.visitSiteEditor( {
			postId: singleTemplate!.id,
			postType: 'wp_template',
			canvas: 'edit',
		} );
		await expect(
			editor.canvas.locator( '.wp-block-post-content' )
		).toBeVisible();
		await editor.insertBlock( { name: BLOCK } );

		const block = editor.canvas.locator( `[data-type="${ BLOCK }"]` );
		const titles = block.locator( '.wp-block-post-title:visible' );
		await expect( titles ).toHaveCount( 3 );

		// 表示件数を変えると、プレビューの件数も変わる
		await page.evaluate( ( name ) => {
			const { select, dispatch } = ( window as any ).wp.data;
			const [ clientId ] =
				select( 'core/block-editor' ).getBlocksByName( name );
			dispatch( 'core/block-editor' ).updateBlockAttributes( clientId, {
				numberOfPosts: 2,
			} );
		}, BLOCK );
		await expect( titles ).toHaveCount( 2 );
	} );
} );
