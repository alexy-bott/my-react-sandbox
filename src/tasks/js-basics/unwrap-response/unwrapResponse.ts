// Условие: Реализуй функцию unwrapResponse, которая принимает ответ API и возвращает поле data, если запрос завершился успешно.
// Если ответ содержит ошибку, необходимо определить и реализовать корректное поведение функции.

// Вспомогательные типы

type User = {
    id: string;
    name: string;
};

type Product = {
    id: string;
    price: number;
};

type ApiResponse<T> =
    | { status: "success"; data: T }
    | { status: "error"; message: string };

// Сигнатура функции

function unwrapResponse<T>(
    response: ApiResponse<T>,
): T {

}
