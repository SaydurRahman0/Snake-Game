/*
 * ============================================================
 *  SNAKE GAME (Console) - Computer Graphics Assignment
 * ============================================================
 *  Controls:
 *    Arrow Keys : Move the snake (Up / Down / Left / Right)
 *    P          : Pause / Resume
 *    X          : Exit the game
 *    R          : Restart after Game Over
 *
 *  Compile (MinGW / g++ on Windows):
 *    g++ -std=c++11 -O2 -o snake.exe main.cpp
 * ============================================================
 */

#include <iostream>
#include <vector>
#include <string>
#include <cstdlib>
#include <ctime>
#include <cstring>
#include <conio.h>   // _kbhit(), _getch()
#include <windows.h> // Sleep(), console API

using namespace std;

// ---------------- Game constants ----------------
const int WIDTH = 40;                      // number of cells inside the wall (X axis)
const int HEIGHT = 16;                     // number of cells inside the wall (Y axis)
const int OFF_X = 2;                       // console column where game cell x = 0 is drawn
const int OFF_Y = 3;                       // console row    where game cell y = 0 is drawn
const int SPEED_MS = 120;                  // delay between two moves (smaller = faster)
const int STATUS_ROW = OFF_Y + HEIGHT + 2; // row used for pause / game over text

// Console text colours (Windows character attributes)
const int COLOR_DEFAULT = 7;
const int COLOR_WALL = 8;   // dark gray
const int COLOR_SCORE = 15; // bright white
const int COLOR_BODY = 10;  // bright green
const int COLOR_HEAD = 14;  // yellow
const int COLOR_FOOD = 12;  // bright red
const int COLOR_WARN = 13;  // magenta
const int COLOR_GOOD = 10;  // green

// ---------------- Game state ----------------
struct Point
{
    int x, y;
};

vector<Point> snake; // snake[0] is the head, the rest is the body
Point food;          // current food position
Point dir;           // direction the snake is actually moving
Point nextDir;       // direction requested by the player
int score = 0;
bool paused = false;
bool gameOver = false;
bool win = false;

HANDLE hOut; // handle of the console output screen

// ---------------- Small console helpers ----------------
void GotoXY(int x, int y)
{
    COORD pos = {(SHORT)x, (SHORT)y};
    SetConsoleCursorPosition(hOut, pos);
}

void SetColor(int color)
{
    SetConsoleTextAttribute(hOut, color);
}

void HideCursor()
{
    CONSOLE_CURSOR_INFO info;
    GetConsoleCursorInfo(hOut, &info);
    info.bVisible = FALSE;
    SetConsoleCursorInfo(hOut, &info);
}

// Writes a message on the status line (used for PAUSED / GAME OVER text).
void ShowStatus(const string &msg, int color)
{
    SetColor(color);
    GotoXY(1, STATUS_ROW);
    string line = msg;
    line.resize(70, ' '); // pad with spaces so old text disappears
    cout << line;
    SetColor(COLOR_DEFAULT);
}

void ClearStatus()
{
    SetColor(COLOR_DEFAULT);
    GotoXY(1, STATUS_ROW);
    cout << string(70, ' ');
    SetColor(COLOR_DEFAULT);
}

// ---------------- Function declarations ----------------
void Setup();
void Draw();
bool Input();
void Logic();
void GenerateFood();
bool GameOver();

// ---------------- 1. Setup ----------------
// Initialises the console, draws the static wall, and resets the game state.
void Setup()
{
    system("cls");
    HideCursor();
    SetConsoleTitle(TEXT("Snake Game - Computer Graphics Assignment"));

    // ---- Draw the rectangular wall (static part, drawn only once) ----
    SetColor(COLOR_WALL);
    string horizontal = "+" + string(WIDTH, '-') + "+";

    GotoXY(1, OFF_Y - 1); // top wall
    cout << horizontal;

    for (int y = 0; y < HEIGHT; ++y)
    { // left and right walls
        GotoXY(1, OFF_Y + y);
        cout << '|';
        GotoXY(WIDTH + 2, OFF_Y + y);
        cout << '|';
    }

    GotoXY(1, OFF_Y + HEIGHT); // bottom wall
    cout << horizontal;

    // ---- Static help line ----
    SetColor(COLOR_DEFAULT);
    GotoXY(1, 1);
    cout << "  Arrows: Move      P: Pause      X: Exit";

    // ---- Reset the snake ----
    snake.clear();
    int cx = WIDTH / 2, cy = HEIGHT / 2;
    snake.push_back(Point{cx, cy});     // head
    snake.push_back(Point{cx - 1, cy}); // body
    snake.push_back(Point{cx - 2, cy}); // tail

    dir = Point{1, 0}; // start moving to the right
    nextDir = dir;
    score = 0;
    paused = false;
    gameOver = false;
    win = false;

    GenerateFood();
    Draw();
}

// ---------------- 2. Draw ----------------
// Renders one animation frame: score line + play field + coloured food/head.
void Draw()
{
    // ---- Score bar on the top row ----
    string info = "  Score: " + to_string(score) +
                  "    Length: " + to_string((int)snake.size());
    info.resize(70, ' '); // clear leftovers from before
    SetColor(COLOR_SCORE);
    GotoXY(1, 0);
    cout << info;

    // ---- Build the field in memory first (prevents flickering) ----
    static char grid[HEIGHT][WIDTH];
    memset(grid, ' ', sizeof(grid));

    for (size_t i = 0; i < snake.size(); ++i)
        grid[snake[i].y][snake[i].x] = (i == 0) ? 'O' : 'o'; // 'O' head, 'o' body

    if (grid[food.y][food.x] == ' ') // food is hidden if head covers it
        grid[food.y][food.x] = '*';

    // ---- Blit the field to the screen row by row ----
    SetColor(COLOR_BODY);
    for (int y = 0; y < HEIGHT; ++y)
    {
        GotoXY(OFF_X, OFF_Y + y);
        cout.write(grid[y], WIDTH);
    }

    // ---- Redraw food and head with their own colours ----
    SetColor(COLOR_FOOD);
    GotoXY(food.x + OFF_X, food.y + OFF_Y);
    cout << '*';

    SetColor(COLOR_HEAD);
    GotoXY(snake[0].x + OFF_X, snake[0].y + OFF_Y);
    cout << 'O';

    SetColor(COLOR_DEFAULT);
}

// ---------------- 3. Input ----------------
// Reads the keyboard without stopping the game.
// Returns false when the player presses X (exit).
bool Input()
{
    while (_kbhit())
    {
        int key = _getch();

        if (key == 0 || key == 224)
        {
            // Extended key: the second _getch() gives the real code
            int code = _getch();
            Point wanted = dir;

            switch (code)
            {
            case 72:
                wanted = Point{0, -1};
                break; // Up arrow
            case 80:
                wanted = Point{0, 1};
                break; // Down arrow
            case 75:
                wanted = Point{-1, 0};
                break; // Left arrow
            case 77:
                wanted = Point{1, 0};
                break; // Right arrow
            default:
                continue; // other special key
            }

            // A snake must never turn 180 degrees into its own body:
            // reject the move if it is the exact opposite of the current direction.
            bool opposite = (wanted.x == -dir.x && wanted.y == -dir.y);
            if (!opposite && !paused)
                nextDir = wanted;
        }
        else if (key == 'p' || key == 'P')
        {
            paused = !paused;
            if (paused)
                ShowStatus("  PAUSED  -  press P to resume", COLOR_WARN);
            else
                ClearStatus();
        }
        else if (key == 'x' || key == 'X')
        {
            return false;
        }
    }
    return true;
}

// ---------------- 4. Logic ----------------
// Applies one movement step and every game rule for that step.
void Logic()
{
    // Use the latest requested direction (already checked in Input()).
    dir = nextDir;

    // The head would move to this cell
    Point newHead = Point{snake[0].x + dir.x, snake[0].y + dir.y};

    // ---- Rule 1: wall collision ----
    if (newHead.x < 0 || newHead.x >= WIDTH ||
        newHead.y < 0 || newHead.y >= HEIGHT)
    {
        gameOver = true;
        return;
    }

    bool willEat = (newHead.x == food.x && newHead.y == food.y);

    // ---- Rule 2: self collision ----
    // If the snake does not grow, the tail cell becomes empty this step,
    // so moving into the tail is allowed -> skip the last segment.
    size_t segmentsToCheck = willEat ? snake.size() : snake.size() - 1;
    for (size_t i = 0; i < segmentsToCheck; ++i)
    {
        if (snake[i].x == newHead.x && snake[i].y == newHead.y)
        {
            gameOver = true;
            return;
        }
    }

    // ---- Rule 3: move the snake ----
    snake.insert(snake.begin(), newHead); // add the new head at the front

    if (willEat)
    {
        score += 10; // eat -> score up, keep the tail (grow)
        if ((int)snake.size() == WIDTH * HEIGHT)
        {
            win = true; // the whole board is filled
            gameOver = true;
        }
        else
        {
            GenerateFood();
        }
    }
    else
    {
        snake.pop_back(); // remove the tail -> the snake slides
    }
}

// ---------------- 5. GenerateFood ----------------
// Places food on a random empty cell (never on the snake).
void GenerateFood()
{
    while (true)
    {
        int fx = rand() % WIDTH;  // random column
        int fy = rand() % HEIGHT; // random row

        bool onSnake = false;
        for (size_t i = 0; i < snake.size(); ++i)
        {
            if (snake[i].x == fx && snake[i].y == fy)
            {
                onSnake = true;
                break;
            }
        }

        if (!onSnake)
        {
            food = Point{fx, fy};
            return;
        }
        // otherwise try another random cell
    }
}

// ---------------- 6. GameOver ----------------
// Shows the end message and waits for R (restart) or X (exit).
// Returns true when the player wants to restart.
bool GameOver()
{
    SetColor(win ? COLOR_GOOD : COLOR_FOOD);
    GotoXY(1, STATUS_ROW);
    cout << (win ? "  *** YOU WIN!  THE SNAKE FILLED THE BOARD  ***"
                 : "  *** GAME OVER ***                    ");

    SetColor(COLOR_SCORE);
    GotoXY(1, STATUS_ROW + 1);
    cout << "  Final Score: " << score << "          ";

    GotoXY(1, STATUS_ROW + 2);
    cout << "  Press R to Restart   or   X to Exit          ";

    while (true)
    {
        int key = _getch();
        if (key == 'r' || key == 'R')
            return true;
        if (key == 'x' || key == 'X')
            return false;
    }
}

// ---------------- 7. main ----------------
// Main game loop: Input -> Logic -> Draw, repeated with Sleep().
int main()
{
    hOut = GetStdHandle(STD_OUTPUT_HANDLE);
    srand((unsigned)time(nullptr)); // new random food every run

    Setup();

    while (true)
    {
        if (!Input()) // X pressed -> exit
            break;

        if (!paused && !gameOver)
        {
            Logic();
            Draw();

            if (gameOver)
            {
                if (GameOver()) // R pressed -> restart
                    Setup();
                else // X pressed -> exit
                    break;
            }
        }

        Sleep(paused ? 30 : SPEED_MS); // control movement speed / pause polling
    }

    GotoXY(1, STATUS_ROW + 3); // park the cursor below the game
    SetColor(COLOR_DEFAULT);
    return 0;
}
